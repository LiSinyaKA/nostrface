/**
 * ow download <org/name> --dir ./models --relay ws://... [--revision <sha>]
 *        [--author <npub|hex>]...
 *
 * Resolves the kind-2003 event (newest matching; `--revision` pins an
 * upstream commit, `--author` restricts to trusted publishers), builds the
 * magnet, and downloads over HTTP(S) web seeds with resume (Range against a
 * .part file) and streaming SHA-256 verification.
 *
 * Web seed URL semantics:
 *   ["webseed", base, "flat"]  → base + path   (HF resolve layout)
 *   ["webseed", base]          → base + path   (legacy OpenWeights layout),
 *                                then BEP-19 base + <torrent name>/path when
 *                                the torrent name is known
 * If no web seeds are published, emits the magnet plus a machine-readable
 * needs_torrent_client result.
 */

import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, stat, rename } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";

import { nip19 } from "nostr-tools";
import { RelayPool, parseModelEvent } from "@openweights/core/node";
import type { ParsedModelEvent, WebSeed } from "@openweights/core/node";

import { hfToken } from "./hf.js";
import { magnetForEvent } from "./magnet.js";

export interface DownloadFileResult {
  name: string;
  status: "verified" | "tampered" | "missing" | "no-hash-published";
  expected?: string;
  actual?: string;
  size?: number;
  error?: string;
  url?: string;
}

export interface DownloadInput {
  modelId: string;
  dir: string;
  relays: string[];
  /** upstream commit to pin (exact, or unique prefix >= 7 chars) */
  revision?: string;
  /** trusted publisher pubkeys (hex or npub); empty = any */
  authors?: string[];
}

/** Hosts that receive `Authorization: Bearer $HF_TOKEN` (gated repos). */
const HF_HOSTS = new Set(["huggingface.co", "hf.co"]);

function authHeadersFor(url: string): Record<string, string> {
  try {
    const host = new URL(url).hostname;
    const token = hfToken();
    if (token && HF_HOSTS.has(host)) return { authorization: `Bearer ${token}` };
  } catch {
    /* invalid URL: let fetch report it */
  }
  return {};
}

function joinUrl(base: string, encodedPath: string): string {
  return base.endsWith("/") ? base + encodedPath : base + "/" + encodedPath;
}

/** Candidate URLs for one file on one web seed (see header). */
export function webSeedFileUrls(
  seed: WebSeed | string,
  filePath: string,
  torrentName?: string,
): string[] {
  const s: WebSeed = typeof seed === "string" ? { url: seed, flat: false } : seed;
  const enc = filePath.split("/").map(encodeURIComponent).join("/");
  const out = [joinUrl(s.url, enc)];
  if (!s.flat && torrentName && s.url.endsWith("/")) {
    out.push(s.url + encodeURIComponent(torrentName) + "/" + enc); // BEP-19 multi-file
  }
  return out;
}

/** Streaming download of one file with resume support. Throws on HTTP failure. */
export async function downloadFile(
  url: string,
  destPath: string,
  expectedSha256: string,
): Promise<{ status: "verified" | "tampered"; size: number }> {
  const partPath = destPath + ".part";
  // Ensure parent directories exist for nested files (e.g. sub/notes.txt).
  await mkdir(path.dirname(partPath), { recursive: true });
  let existing = 0;
  try {
    existing = (await stat(partPath)).size;
  } catch {
    existing = 0;
  }

  const headers: Record<string, string> = {
    ...authHeadersFor(url),
    ...(existing > 0 ? { Range: "bytes=" + existing + "-" } : {}),
  };
  const res = await fetch(url, { headers });
  if (!res.ok && res.status !== 206) {
    throw new Error("HTTP " + res.status + " for " + url);
  }
  const resume = existing > 0 && res.status === 206;

  const hash = createHash("sha256");
  if (resume) {
    for await (const chunk of createReadStream(partPath)) {
      hash.update(chunk);
    }
  }

  const out = createWriteStream(partPath, { flags: resume ? "a" : "w" });
  let written = resume ? existing : 0;
  if (res.body) {
    for await (const chunk of Readable.fromWeb(res.body as never)) {
      hash.update(chunk);
      written += chunk.length;
      if (!out.write(chunk)) {
        await new Promise<void>((resolve) => out.once("drain", () => resolve()));
      }
    }
  }
  await new Promise<void>((resolve, reject) => {
    out.end((err?: Error | null) => (err ? reject(err) : resolve()));
  });

  const actual = hash.digest("hex");
  await rename(partPath, destPath);
  return {
    status: actual === expectedSha256.toLowerCase() ? "verified" : "tampered",
    size: written,
  };
}

/** Resolve `name` under `dir`, refusing paths that escape it. */
function safeJoin(dir: string, name: string): string | null {
  const abs = path.resolve(dir, name);
  const rel = path.relative(dir, abs);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return abs;
}

/** Try each web seed for each file; verify streamed SHA-256. */
export async function downloadModelFiles(
  files: { name: string; size: number; sha256?: string }[],
  webSeeds: (string | WebSeed)[],
  dir: string,
  options: { torrentName?: string } = {},
): Promise<DownloadFileResult[]> {
  const results: DownloadFileResult[] = [];
  for (const f of files) {
    if (!f.sha256) {
      results.push({ name: f.name, status: "no-hash-published" });
      continue;
    }
    const dest = safeJoin(dir, f.name);
    if (!dest) {
      results.push({ name: f.name, status: "missing", expected: f.sha256, error: "unsafe path in event" });
      continue;
    }
    const candidates = webSeeds.flatMap((w) => webSeedFileUrls(w, f.name, options.torrentName));
    let lastError: string | undefined;
    let done = false;
    for (const url of candidates) {
      try {
        const r = await downloadFile(url, dest, f.sha256);
        results.push({ name: f.name, status: r.status, size: r.size, expected: f.sha256, url });
        done = true;
        break;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }
    if (!done) {
      results.push({ name: f.name, status: "missing", expected: f.sha256, error: lastError });
    }
  }
  return results;
}

/** npub or hex → lowercase hex pubkey. */
export function normalizePubkey(p: string): string {
  const s = p.trim();
  if (/^[0-9a-f]{64}$/i.test(s)) return s.toLowerCase();
  if (s.startsWith("npub1")) {
    const d = nip19.decode(s);
    if (d.type === "npub") return (d.data as string).toLowerCase();
  }
  throw new Error(`invalid author pubkey "${p}" (expected npub1... or 64-hex)`);
}

export interface SelectEventOptions {
  modelId: string;
  revision?: string;
  authors?: string[];
}

function revisionMatches(eventRev: string | undefined, wanted: string): boolean {
  if (!eventRev) return false;
  const a = eventRev.toLowerCase();
  const b = wanted.toLowerCase();
  return a === b || (b.length >= 7 && a.startsWith(b));
}

/** Pick the newest parsed event for modelId, honouring revision/authors. */
export function selectModelEvent(
  parsed: ParsedModelEvent[],
  opts: SelectEventOptions,
): { selected: ParsedModelEvent | null; revisions: string[] } {
  const authors = opts.authors && opts.authors.length > 0
    ? new Set(opts.authors.map(normalizePubkey))
    : null;
  const candidates = parsed.filter(
    (p) => p.modelId === opts.modelId && (!authors || authors.has(p.event.pubkey)),
  );
  const revisions = [...new Set(candidates.map((p) => p.revision).filter((r): r is string => !!r))];
  let selected: ParsedModelEvent | null = null;
  for (const p of candidates) {
    if (opts.revision && !revisionMatches(p.revision, opts.revision)) continue;
    if (!selected || p.event.created_at > selected.event.created_at) selected = p;
  }
  return { selected, revisions };
}

export async function runDownload(
  input: DownloadInput,
  write: (s: string) => void = (s) => process.stdout.write(s),
): Promise<number> {
  if (input.relays.length === 0) {
    throw new Error("download: no relays configured (use --relay or --relays)");
  }
  const pool = new RelayPool(input.relays, { timeoutMs: 8000 });
  await pool.connect();
  let events;
  try {
    events = await pool.query({ kinds: [2003], "#d": [input.modelId] });
  } finally {
    pool.close();
  }

  const parsedAll = events
    .map((ev) => parseModelEvent(ev))
    .filter((p): p is ParsedModelEvent => p !== null);
  const { selected: parsed, revisions } = selectModelEvent(parsedAll, {
    modelId: input.modelId,
    revision: input.revision,
    authors: input.authors,
  });
  if (!parsed) {
    const why = input.revision
      ? `no kind-2003 event for ${input.modelId} at revision ${input.revision}`
      : "no kind-2003 event found for " + input.modelId;
    write(
      JSON.stringify({ ok: false, error: why, availableRevisions: revisions }) + "\n",
    );
    return 1;
  }

  const magnet = magnetForEvent(parsed);
  const common = {
    modelId: input.modelId,
    type: parsed.type,
    revision: parsed.revision,
    infoHash: parsed.infoHashHex,
    infoHashV2: parsed.infoHashV2,
    magnet,
  };

  if (parsed.webSeedEntries.length === 0) {
    write(
      JSON.stringify({
        ok: true,
        needs_torrent_client: true,
        ...common,
        files: parsed.files,
        reason: "no web seeds published; use a torrent client with the magnet",
      }) + "\n",
    );
    return 0;
  }

  const dir = path.resolve(input.dir);
  await mkdir(dir, { recursive: true });
  const results = await downloadModelFiles(parsed.files, parsed.webSeedEntries, dir);
  const allVerified = results.every((r) => r.status === "verified");
  write(
    JSON.stringify(
      {
        ok: allVerified,
        ...common,
        results,
      },
      null,
      2,
    ) + "\n",
  );
  return allVerified ? 0 : 1;
}
