/**
 * ow download <org/model> --dir ./models --relay ws://...
 * Resolves the kind-2003 event, builds the magnet, and downloads via BEP-19
 * web seeds over HTTP(S) with resume (Range requests against a .part file)
 * and streaming SHA-256 verification. If no web seeds are published, emits
 * the magnet plus a machine-readable needs_torrent_client result.
 */

import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, stat, rename } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";

import { RelayPool, createMagnet, parseModelEvent } from "@openweights/core/node";
import type { ParsedModelEvent } from "@openweights/core/node";

export interface DownloadFileResult {
  name: string;
  status: "verified" | "tampered" | "missing" | "no-hash-published";
  expected?: string;
  actual?: string;
  size?: number;
  error?: string;
}

export interface DownloadInput {
  modelId: string;
  dir: string;
  relays: string[];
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

  const headers: Record<string, string> =
    existing > 0 ? { Range: "bytes=" + existing + "-" } : {};
  const res = await fetch(url, { headers });
  if (!res.ok && res.status !== 206) {
    throw new Error("HTTP " + res.status + " for " + url);
  }
  const resume = existing > 0 && res.status === 206;

  let hash = createHash("sha256");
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
      out.write(chunk);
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

/** Try each web seed for each file; verify streamed SHA-256. */
export async function downloadModelFiles(
  files: { name: string; size: number; sha256?: string }[],
  webSeeds: string[],
  dir: string,
): Promise<DownloadFileResult[]> {
  const results: DownloadFileResult[] = [];
  for (const f of files) {
    if (!f.sha256) {
      results.push({ name: f.name, status: "no-hash-published" });
      continue;
    }
    const candidates = webSeeds.map((w) =>
      w.endsWith("/") ? w + f.name : w + "/" + f.name,
    );
    let lastError: string | undefined;
    let done = false;
    for (const url of candidates) {
      try {
        const r = await downloadFile(url, path.join(dir, f.name), f.sha256);
        results.push({ name: f.name, status: r.status, size: r.size, expected: f.sha256 });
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

  let parsed: ParsedModelEvent | null = null;
  for (const ev of events) {
    const p = parseModelEvent(ev);
    if (!p || p.modelId !== input.modelId) continue;
    if (!parsed || p.event.created_at > parsed.event.created_at) parsed = p;
  }
  if (!parsed) {
    write(
      JSON.stringify({ ok: false, error: "no kind-2003 event found for " + input.modelId }) + "\n",
    );
    return 1;
  }

  const totalLength = parsed.files.reduce((s, f) => s + f.size, 0);
  const magnet = createMagnet({
    infoHashHex: parsed.infoHashHex,
    name: input.modelId,
    webSeeds: parsed.webSeeds,
    length: totalLength,
  });

  if (parsed.webSeeds.length === 0) {
    write(
      JSON.stringify({
        ok: true,
        needs_torrent_client: true,
        modelId: input.modelId,
        infoHash: parsed.infoHashHex,
        magnet,
        files: parsed.files,
        reason: "no web seeds published; use a torrent client with the magnet",
      }) + "\n",
    );
    return 0;
  }

  const dir = path.resolve(input.dir);
  await mkdir(dir, { recursive: true });
  const results = await downloadModelFiles(parsed.files, parsed.webSeeds, dir);
  const allVerified = results.every((r) => r.status === "verified");
  write(
    JSON.stringify(
      {
        ok: allVerified,
        modelId: input.modelId,
        infoHash: parsed.infoHashHex,
        magnet,
        results,
      },
      null,
      2,
    ) + "\n",
  );
  return allVerified ? 0 : 1;
}
