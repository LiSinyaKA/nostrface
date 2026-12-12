/**
 * ow search <query>: query the relay pool for kind-2003 events and filter
 * by name/org (every whitespace-separated token must match title or modelId).
 */

import { RelayPool, parseModelEvent } from "@openweights/core/node";

export interface SearchHit {
  title: string;
  modelId: string;
  license?: string;
  architecture?: string;
  quantization?: string;
  params?: string;
  type: "model" | "dataset";
  revision?: string;
  formats: string[];
  totalSize: number;
  infoHash: string;
  infoHashV2?: string;
  files: { name: string; size: number; sha256?: string }[];
  webSeeds: string[];
  pubkey: string;
  created_at: number;
}

export async function runSearch(
  query: string,
  relays: string[],
  write: (s: string) => void = (s) => process.stdout.write(s),
): Promise<number> {
  if (relays.length === 0) {
    throw new Error("search: no relays configured (use --relay or --relays)");
  }
  const pool = new RelayPool(relays, { timeoutMs: 8000 });
  await pool.connect();
  let events;
  try {
    events = await pool.query({ kinds: [2003] });
  } finally {
    pool.close();
  }

  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const results: SearchHit[] = [];
  for (const ev of events) {
    const parsed = parseModelEvent(ev);
    if (!parsed) continue;
    const haystack = (parsed.title + " " + parsed.modelId).toLowerCase();
    if (!tokens.every((t) => haystack.includes(t))) continue;
    results.push({
      title: parsed.title,
      modelId: parsed.modelId,
      license: parsed.license,
      architecture: parsed.architecture,
      quantization: parsed.quantization,
      params: parsed.params,
      type: parsed.type,
      revision: parsed.revision,
      formats: parsed.formats,
      totalSize: parsed.totalSize,
      infoHash: parsed.infoHashHex,
      infoHashV2: parsed.infoHashV2,
      files: parsed.files,
      webSeeds: parsed.webSeeds,
      pubkey: parsed.event.pubkey,
      created_at: parsed.event.created_at,
    });
  }
  results.sort((a, b) => b.created_at - a.created_at);

  write(
    JSON.stringify({ ok: true, query, count: results.length, results }, null, 2) + "\n",
  );
  return 0;
}
