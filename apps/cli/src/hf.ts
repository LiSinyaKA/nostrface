/**
 * Hugging Face import helpers (PRD §5.1 "publish from an existing Hugging
 * Face repo"). Fetches `https://huggingface.co/api/models/<id>` with a hard
 * 10s timeout and parses the response into kind-2003-ready metadata.
 *
 * `parseHfModelApi` is a pure function so it can be unit-tested without
 * network access; `fetchHfModel` wraps it with the real fetch + timeout.
 */

export interface HfImport {
  modelId: string;
  title: string;
  /** SPDX-style license, when detectable from tags */
  license?: string;
  /** architecture label, e.g. "llama" */
  architecture?: string;
  /** parameter count label, e.g. "70B" */
  params?: string;
  files: { name: string; size: number | null }[];
  totalSize: number;
  tags: string[];
  source: "huggingface.co";
}

export const HF_API_BASE = "https://huggingface.co/api/models/";
export const HF_TIMEOUT_MS = 10_000;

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

/** Parse a `GET /api/models/{id}` JSON body into kind-2003-ready metadata.
 *  Tolerant of missing fields; sizes are null when HF omits them. */
export function parseHfModelApi(body: unknown, fallbackId?: string): HfImport {
  if (!body || typeof body !== "object") {
    throw new Error("hf-import: Hugging Face API returned no usable JSON");
  }
  const o = body as Record<string, any>;
  const modelId: string = (typeof o.modelId === "string" && o.modelId)
    || (typeof o.id === "string" && o.id)
    || fallbackId
    || "";
  if (!modelId) throw new Error("hf-import: response has no model id");

  const tags: string[] = Array.isArray(o.tags)
    ? o.tags.filter((t): t is string => typeof t === "string")
    : [];

  // architecture: config.architectures[0] lowercased, else config.model_type
  let architecture: string | undefined;
  const config = o.config && typeof o.config === "object" ? o.config : {};
  if (Array.isArray(config.architectures) && typeof config.architectures[0] === "string") {
    architecture = config.architectures[0].toLowerCase();
  } else if (typeof config.model_type === "string") {
    architecture = config.model_type.toLowerCase();
  }

  // parameter count from safetensors metadata
  const params = formatParams(o.safetensors?.parameters?.total);

  // file list: siblings[].rfilename with optional size
  const siblings = Array.isArray(o.siblings) ? o.siblings : [];
  const files = siblings
    .filter((s): s is Record<string, any> => !!s && typeof s === "object" && typeof s.rfilename === "string")
    .map((s) => ({
      name: s.rfilename,
      size: typeof s.size === "number" && Number.isFinite(s.size) ? s.size : null,
    }));

  const totalSize = files.reduce((sum, f) => sum + (f.size ?? 0), 0);
  const title = typeof o.pipeline_tag === "string" ? `${modelId} (${o.pipeline_tag})` : modelId;

  return {
    modelId,
    title,
    license: typeof o.cardData?.license === "string" ? o.cardData.license.toLowerCase() : detectLicense(tags),
    architecture,
    params,
    files,
    totalSize,
    tags,
    source: "huggingface.co",
  };
}

/** Fetch a model from the Hugging Face API with a hard timeout. Throws a
 *  machine-readable error when offline / unreachable / HTTP error. */
export async function fetchHfModel(
  modelId: string,
  timeoutMs: number = HF_TIMEOUT_MS,
): Promise<HfImport> {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(modelId)) {
    throw new Error(`hf-import: invalid model id "${modelId}" (expected org/model)`);
  }
  const url = HF_API_BASE + encodeURIComponent(modelId);
  let res: Response;
  try {
    res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `hf-import: cannot reach huggingface.co (${msg}) — check your network or Tor/proxy setup`,
    );
  }
  if (res.status === 404) {
    throw new Error(`hf-import: model "${modelId}" not found on huggingface.co (HTTP 404)`);
  }
  if (res.status === 401 || res.status === 403) {
    throw new Error(
      `hf-import: huggingface.co refused the request (HTTP ${res.status}) — gated model? set HF_TOKEN`,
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
  return parseHfModelApi(body, modelId);
}