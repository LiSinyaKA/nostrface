/**
 * Shared magnet construction for CLI outputs (info/download/torznab):
 * v1 + v2 exact topics, the event's trackers, BEP-19 web seeds only (flat
 * seeds don't follow BEP-19 URL semantics, so other clients must not get
 * them as `ws=`).
 */

import { createMagnet, type ParsedModelEvent } from "@openweights/core/node";

export function magnetForEvent(p: ParsedModelEvent, name: string = p.modelId): string {
  const x = p.infoHashHex.toLowerCase();
  const v1 = /^[0-9a-f]{40}$/.test(x) ? x : undefined;
  const v2 = p.infoHashV2 ?? (/^[0-9a-f]{64}$/.test(x) ? x : undefined);
  const bep19 = (p.webSeedEntries ?? p.webSeeds.map((url) => ({ url, flat: false })))
    .filter((w) => !w.flat)
    .map((w) => w.url);
  return createMagnet({
    infoHashHex: v1,
    infoHashV2Hex: v2,
    name,
    trackers: p.trackers ?? [],
    webSeeds: bep19.length > 0 ? bep19 : undefined,
    length: p.totalSize ?? p.files.reduce((s, f) => s + f.size, 0),
  });
}
