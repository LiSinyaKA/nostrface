/**
 * Hugging Face import helpers (PRD §5.1 "publish from an existing Hugging
 * Face repo"), for models and datasets.
 *
 *   GET /api/{models|datasets}/<id>[/revision/<rev>]   repo info (+ `sha`)
 *   GET /api/{models|datasets}/<id>/tree/<sha>?recursive=true
 *                                                     per-file size + LFS
 *                                                     sha256 (paginated
 *                                                     via Link rel="next")
 *
 * The commit `sha` becomes the kind-2003 `revision`; per-file SHA-256 comes
 * from upstream LFS metadata (not a local recompute); the flat web seed
 * `https://huggingface.co/[datasets/]<id>/resolve/<sha>/` is pinned to that
 * commit so the bytes can't drift.
 *
 * Parsers are pure (unit-tested on fixtures); `fetchHfRepo` adds fetch with a
 * hard timeout, `HF_TOKEN` passthrough and an injectable fetch for tests.
 */

import { detectFormats } from "@openweights/core/node";

export type HfRepoType = "model" | "dataset";

export interface HfFile {
  name: string;
  size: number | null;
  /** upstream LFS SHA-256 (hex), when the file is LFS-tracked */
  sha256?: string;
  /** git blob oid (sha1 hex) as reported by the tree API */
  gitOid?: string;
}

export interface HfImport {
  modelId: string;
  title: string;
  type: HfRepoType;
  /** upstream commit sha the metadata (and web seed) is pinned to */
  revision?: string;
  /** https://huggingface.co/[datasets/]<id> */
  upstream: string;
  /** flat web seed base pinned to `revision` (trailing slash) */
  webSeed?: string;
  /** SPDX-style license, when detectable from tags / card data */
  license?: string;
  /** architecture label, e.g. "llama" (models) */
  architecture?: string;
  /** parameter count label, e.g. "70B" (models) */
  params?: string;
  files: HfFile[];
  formats: string[];
  totalSize: number;
  tags: string[];
  gated?: boolean;
  source: "huggingface.co";
}

export const HF_ENDPOINT = "https://huggingface.co";
/** @deprecated kept for compatibility; use HF_ENDPOINT */
export const HF_API_BASE = "https://huggingface.co/api/models/";
export const HF_TIMEOUT_MS = 10_000;

const ID_RE = /^(?:[A-Za-z0-9_.-]+\/)?[A-Za-z0-9_.-]+$/;

function encodeId(id: string): string {
  return id.split("/").map(encodeURIComponent).join("/");
}

function typePrefix(type: HfRepoType): string {
  return type === "dataset" ? "datasets/" : "";
}

/** https://huggingface.co/[datasets/]<id> */
export function hfUpstreamUrl(id: string, type: HfRepoType = "model", endpoint = HF_ENDPOINT): string {
  return `${endpoint}/${typePrefix(type)}${encodeId(id)}`;
}

/** Flat web seed base: https://huggingface.co/[datasets/]<id>/resolve/<rev>/ */
export function hfResolveBase(
  id: string,
  revision: string,
  type: HfRepoType = "model",
  endpoint = HF_ENDPOINT,
): string {
  return `${hfUpstreamUrl(id, type, endpoint)}/resolve/${encodeURIComponent(revision)}/`;
}

/** Normalize a parameter-count number (HF safetensors.parameters.total). */
export function formatParams(n?: number | null): string | undefined {
  if (!n || !Number.isFinite(n) || n <= 0) return undefined;
  if (n >= 1e9) return trimNum(n / 1e9) + "B";
  if (n >= 1e6) return trimNum(n / 1e6) + "M";
  if (n >= 1e3) return trimNum(n / 1e3) + "K";
  return String(n);
}

function trimNum(x: number): string {
  const s = x.toFixed(2);
  return s.replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
}

/** Detect an SPDX-ish license from HF tags (e.g. "license:apache-2.0",
 *  "mit", "cc-by-4.0"). */
export function detectLicense(tags: string[] = []): string | undefined {
  for (const t of tags) {
    const m = /^license:([a-z0-9.+-]+)$/i.exec(t);
    if (m) return m[1].toLowerCase();
  }
  // bare tag that looks like a license
  for (const t of tags) {
    if (/^(mit|apache-\d(\.\d)?|bsd-\d|gpl-\d(\.\d)?|agpl-\d(\.\d)?|lgpl|cc-by(-sa)?-\d(\.\d)?|unlicense|mpl-\d(\.\d)?|wtfpl)$/i
      .test(t)) {
      return t.toLowerCase();
    }
  }
  return undefined;
}

function isRecord(x: unknown): x is Record<string, any> {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

/** Parse `GET /api/{models|datasets}/<id>` into kind-2003-ready metadata.
 *  Tolerant of missing fields; sizes are null when HF omits them. */
export function parseHfRepoApi(
  body: unknown,
  options: { type?: HfRepoType; fallbackId?: string; endpoint?: string } = {},
): HfImport {
  const type = options.type ?? "model";
  if (!isRecord(body)) {
    throw new Error("hf-import: Hugging Face API returned no usable JSON");
  }
  const o = body;
  const modelId: string = (typeof o.modelId === "string" && o.modelId)
    || (typeof o.id === "string" && o.id)
    || options.fallbackId
    || "";
  if (!modelId) throw new Error(`hf-import: response has no ${type} id`);

  const tags: string[] = Array.isArray(o.tags)
    ? o.tags.filter((t): t is string => typeof t === "string")
    : [];
  const card = isRecord(o.cardData) ? o.cardData : {};

  let architecture: string | undefined;
  let params: string | undefined;
  if (type === "model") {
    // architecture: config.architectures[0] lowercased, else config.model_type
    const config = isRecord(o.config) ? o.config : {};
    if (Array.isArray(config.architectures) && typeof config.architectures[0] === "string") {
      architecture = config.architectures[0].toLowerCase();
    } else if (typeof config.model_type === "string") {
      architecture = config.model_type.toLowerCase();
    }
    params = formatParams(o.safetensors?.parameters?.total);
  }

  let license = detectLicense(tags);
  if (!license) {
    const cl = Array.isArray(card.license) ? card.license[0] : card.license;
    if (typeof cl === "string" && /^[a-z0-9.+-]+$/i.test(cl)) license = cl.toLowerCase();
  }

  // file list: siblings[].rfilename with optional size
  const siblings = Array.isArray(o.siblings) ? o.siblings : [];
  const files: HfFile[] = siblings
    .filter((s): s is Record<string, any> => isRecord(s) && typeof s.rfilename === "string")
    .map((s) => ({
      name: s.rfilename,
      size: typeof s.size === "number" && Number.isFinite(s.size) ? s.size : null,
    }));

  const totalSize = files.reduce((sum, f) => sum + (f.size ?? 0), 0);
  let title: string;
  if (type === "dataset") {
    title = typeof card.pretty_name === "string" && card.pretty_name ? card.pretty_name : modelId;
  } else {
    title = typeof o.pipeline_tag === "string" ? `${modelId} (${o.pipeline_tag})` : modelId;
  }
  const revision = typeof o.sha === "string" && /^[0-9a-f]{40}$/i.test(o.sha)
    ? o.sha.toLowerCase()
    : undefined;
  const endpoint = options.endpoint ?? HF_ENDPOINT;

  const out: HfImport = {
    modelId,
    title,
    type,
    upstream: hfUpstreamUrl(modelId, type, endpoint),
    license,
    architecture,
    params,
    files,
    formats: detectFormats(files.map((f) => f.name), type),
    totalSize,
    tags,
    source: "huggingface.co",
  };
  if (revision) {
    out.revision = revision;
    out.webSeed = hfResolveBase(modelId, revision, type, endpoint);
  }
  if (o.gated !== undefined && o.gated !== false) out.gated = true;
  return out;
}

/** Back-compat: model payload parser. */
export function parseHfModelApi(body: unknown, fallbackId?: string): HfImport {
  return parseHfRepoApi(body, { type: "model", fallbackId });
}

export function parseHfDatasetApi(body: unknown, fallbackId?: string): HfImport {
  return parseHfRepoApi(body, { type: "dataset", fallbackId });
}

/** Parse one page of `GET /api/.../tree/<rev>?recursive=true` (files only). */
export function parseHfTree(body: unknown): HfFile[] {
  if (!Array.isArray(body)) throw new Error("hf-import: tree API returned non-array JSON");
  const out: HfFile[] = [];
  for (const e of body) {
    if (!isRecord(e) || e.type !== "file" || typeof e.path !== "string") continue;
    const f: HfFile = {
      name: e.path,
      size: typeof e.size === "number" && Number.isFinite(e.size) ? e.size : null,
    };
    if (typeof e.oid === "string" && /^[0-9a-f]{40}$/i.test(e.oid)) f.gitOid = e.oid.toLowerCase();
    if (isRecord(e.lfs)) {
      const sha = typeof e.lfs.oid === "string" ? e.lfs.oid.replace(/^sha256:/, "") : "";
      if (/^[0-9a-f]{64}$/i.test(sha)) f.sha256 = sha.toLowerCase();
      if (typeof e.lfs.size === "number") f.size = e.lfs.size;
    }
    out.push(f);
  }
  return out;
}

/** Replace the siblings-derived file list with tree-API files (sizes + LFS
 *  sha256), recomputing totals and formats. */
export function mergeHfTree(imp: HfImport, treeFiles: HfFile[]): HfImport {
  const files = [...treeFiles].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return {
    ...imp,
    files,
    totalSize: files.reduce((s, f) => s + (f.size ?? 0), 0),
    formats: detectFormats(files.map((f) => f.name), imp.type),
  };
}

/** `Link: <url>; rel="next"` → url */
export function nextLink(header: string | null): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(",")) {
    const m = /<([^>]+)>\s*;\s*rel="?next"?/i.exec(part);
    if (m) return m[1];
  }
  return undefined;
}

export interface FetchHfOptions {
  type?: HfRepoType;
  /** branch/tag/commit to resolve; default the repo's default branch */
  revision?: string;
  timeoutMs?: number;
  /** bearer token; default env HF_TOKEN (or HUGGING_FACE_HUB_TOKEN) */
  token?: string;
  endpoint?: string;
  /** skip the tree call (no per-file sha256) */
  skipTree?: boolean;
  fetchImpl?: typeof fetch;
}

export function hfToken(explicit?: string): string | undefined {
  return explicit || process.env.HF_TOKEN || process.env.HUGGING_FACE_HUB_TOKEN || undefined;
}

async function hfGetJson(
  url: string,
  what: string,
  opts: FetchHfOptions,
): Promise<{ body: unknown; next?: string }> {
  const doFetch = opts.fetchImpl ?? fetch;
  const headers: Record<string, string> = { accept: "application/json" };
  const token = hfToken(opts.token);
  if (token) headers.authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await doFetch(url, {
      signal: AbortSignal.timeout(opts.timeoutMs ?? HF_TIMEOUT_MS),
      headers,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `hf-import: cannot reach huggingface.co (${msg}) — check your network or Tor/proxy setup`,
    );
  }
  if (res.status === 404) {
    const hint = opts.type !== "dataset" ? " (is it a dataset? pass --dataset)" : "";
    throw new Error(`hf-import: ${what} not found on huggingface.co (HTTP 404)${hint}`);
  }
  if (res.status === 401 || res.status === 403) {
    throw new Error(
      `hf-import: huggingface.co refused the request (HTTP ${res.status}) — gated or private repo? set HF_TOKEN`,
    );
  }
  if (!res.ok) {
    throw new Error(`hf-import: huggingface.co API error (HTTP ${res.status})`);
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new Error("hf-import: huggingface.co returned non-JSON body");
  }
  return { body, next: nextLink(res.headers.get("link")) };
}

/** Fetch repo info (+ recursive tree for LFS sha256) for a model or dataset. */
export async function fetchHfRepo(id: string, opts: FetchHfOptions = {}): Promise<HfImport> {
  const type = opts.type ?? "model";
  if (!ID_RE.test(id)) {
    throw new Error(`hf-import: invalid ${type} id "${id}" (expected org/name)`);
  }
  const endpoint = (opts.endpoint ?? HF_ENDPOINT).replace(/\/+$/, "");
  const api = `${endpoint}/api/${type}s/${encodeId(id)}`;
  const infoUrl = opts.revision ? `${api}/revision/${encodeURIComponent(opts.revision)}` : api;
  const { body } = await hfGetJson(infoUrl, `${type} "${id}"`, { ...opts, type });
  let imp = parseHfRepoApi(body, { type, fallbackId: id, endpoint });
  if (opts.skipTree) return imp;

  const treeRev = imp.revision ?? opts.revision ?? "main";
  let url: string | undefined = `${api}/tree/${encodeURIComponent(treeRev)}?recursive=true`;
  const treeFiles: HfFile[] = [];
  for (let page = 0; url && page < 1000; page++) {
    const r: { body: unknown; next?: string } = await hfGetJson(url, `tree of "${id}"`, { ...opts, type });
    treeFiles.push(...parseHfTree(r.body));
    url = r.next;
  }
  imp = mergeHfTree(imp, treeFiles);
  return imp;
}

/** Back-compat wrapper: model metadata with a hard timeout. */
export async function fetchHfModel(
  modelId: string,
  timeoutMs: number = HF_TIMEOUT_MS,
): Promise<HfImport> {
  return fetchHfRepo(modelId, { type: "model", timeoutMs });
}
