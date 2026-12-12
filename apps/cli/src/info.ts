/**
 * ow info <org/model>: resolve the latest kind-2003 event for a model id
 * from the relay pool, print the parsed event + magnet.
 */

import { RelayPool, parseModelEvent } from "@openweights/core/node";
import { magnetForEvent } from "./magnet.js";

import type { ParsedModelEvent } from "@openweights/core/node";

export async function runInfo(
  modelId: string,
  relays: string[],
  write: (s: string) => void = (s) => process.stdout.write(s),
): Promise<number> {
  if (relays.length === 0) {
    throw new Error("info: no relays configured (use --relay or --relays)");
  }
  const pool = new RelayPool(relays, { timeoutMs: 8000 });
  await pool.connect();
  let events;
  try {
    events = await pool.query({ kinds: [2003], "#d": [modelId] });
  } finally {
    pool.close();
  }

  let latest: ParsedModelEvent | null = null;
  for (const ev of events) {
    const parsed = parseModelEvent(ev);
    if (!parsed) continue;
    if (parsed.modelId !== modelId) continue;
    if (!latest || parsed.event.created_at > latest.event.created_at) {
      latest = parsed;
    }
  }
  if (!latest) {
    write(
      JSON.stringify({ ok: false, error: "no kind-2003 event found for " + modelId }) + "\n",
    );
    return 1;
  }

  const magnet = magnetForEvent(latest);

  write(
    JSON.stringify(
      {
        ok: true,
        modelId: latest.modelId,
        title: latest.title,
        license: latest.license,
        architecture: latest.architecture,
        quantization: latest.quantization,
        params: latest.params,
        type: latest.type,
        revision: latest.revision,
        upstream: latest.upstream,
        formats: latest.formats,
        totalSize: latest.totalSize,
        infoHash: latest.infoHashHex,
        infoHashV2: latest.infoHashV2,
        trackers: latest.trackers,
        files: latest.files,
        webSeeds: latest.webSeeds,
        webSeedEntries: latest.webSeedEntries,
        categories: latest.categories,
        description: latest.description,
        pubkey: latest.event.pubkey,
        created_at: latest.event.created_at,
        magnet,
        event: latest.event,
      },
      null,
      2,
    ) + "\n",
  );
  return 0;
}
