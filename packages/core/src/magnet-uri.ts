/**
 * Magnet URI build/parse (browser-safe, dependency-free). Shared by the
 * browser entry (./browser/magnet.ts) and the node entry (./metainfo.ts).
 *
 * Hybrid torrents carry two exact topics: `xt=urn:btih:<v1 sha1 hex>` and
 * `xt=urn:btmh:1220<v2 sha256 hex>` (BEP-9 + BEP-52 multihash form).
 */

export interface MagnetOptions {
  /** v1 infohash (40 hex). At least one of v1/v2 is required. */
  infoHashHex?: string;
  /** v2 infohash (64 hex sha-256, without the 1220 multihash prefix) */
  infoHashV2Hex?: string;
  name?: string;
  trackers?: string[];
  /** BEP-19 web seeds (one `ws=` per seed) */
  webSeeds?: string[];
  /** exact total length (xl) */
  length?: number;
}

export interface ParsedMagnet {
  /** v1 infohash (40 hex), when the magnet carries `urn:btih` */
  infoHashHex?: string;
  /** v2 infohash (64 hex), when the magnet carries `urn:btmh:1220…` */
  infoHashV2Hex?: string;
  name?: string;
  trackers: string[];
  webSeeds: string[];
  length?: number;
}

/** multihash prefix for sha2-256 (code 0x12) with a 32-byte digest (0x20) */
export const BTMH_SHA256_PREFIX = "1220";

const V1_RE = /^[0-9a-f]{40}$/;
const V2_RE = /^[0-9a-f]{64}$/;

export function createMagnet(options: MagnetOptions): string {
  const v1 = options.infoHashHex?.toLowerCase();
  const v2 = options.infoHashV2Hex?.toLowerCase();
  if (v1 === undefined && v2 === undefined) {
    throw new Error("createMagnet: invalid v1 infohash (none given)");
  }
  if (v1 !== undefined && !V1_RE.test(v1)) {
    throw new Error(`createMagnet: invalid v1 infohash "${options.infoHashHex}"`);
  }
  if (v2 !== undefined && !V2_RE.test(v2)) {
    throw new Error(`createMagnet: invalid v2 infohash "${options.infoHashV2Hex}"`);
  }
  // Build the query string manually: URLSearchParams would percent-encode the
  // colons of `urn:btih:`, which conventional magnet URIs keep raw.
  const parts: string[] = [];
  if (v1) parts.push(`xt=urn:btih:${v1}`);
  if (v2) parts.push(`xt=urn:btmh:${BTMH_SHA256_PREFIX}${v2}`);
  if (options.name) parts.push(`dn=${encodeURIComponent(options.name)}`);
  for (const tr of options.trackers ?? []) parts.push(`tr=${encodeURIComponent(tr)}`);
  for (const ws of options.webSeeds ?? []) parts.push(`ws=${encodeURIComponent(ws)}`);
  if (options.length !== undefined) parts.push(`xl=${options.length}`);
  return `magnet:?${parts.join("&")}`;
}

export function parseMagnet(uri: string): ParsedMagnet {
  const prefix = "magnet:?";
  if (!uri.startsWith(prefix)) throw new Error("parseMagnet: not a magnet URI");
  const params = new URLSearchParams(uri.slice(prefix.length));
  const xts = params.getAll("xt");
  if (xts.length === 0) throw new Error("parseMagnet: missing xt");

  let infoHashHex: string | undefined;
  let infoHashV2Hex: string | undefined;
  for (const xt of xts) {
    if (xt.startsWith("urn:btih:")) {
      const hex = xt.slice("urn:btih:".length);
      if (!/^[0-9a-fA-F]{40}$/.test(hex)) {
        throw new Error("parseMagnet: invalid infohash (expected 40 hex chars)");
      }
      infoHashHex ??= hex.toLowerCase();
    } else if (xt.startsWith("urn:btmh:")) {
      const mh = xt.slice("urn:btmh:".length).toLowerCase();
      if (!mh.startsWith(BTMH_SHA256_PREFIX) || !V2_RE.test(mh.slice(4))) {
        throw new Error("parseMagnet: invalid v2 infohash (expected urn:btmh:1220<64 hex>)");
      }
      infoHashV2Hex ??= mh.slice(4);
    }
  }
  if (!infoHashHex && !infoHashV2Hex) {
    throw new Error(`parseMagnet: unsupported xt "${xts[0]}" (expected urn:btih or urn:btmh)`);
  }

  // `ws`: one per seed (standard), or the legacy comma-joined single value.
  const webSeeds: string[] = [];
  for (const raw of params.getAll("ws")) {
    const pieces = raw.split(",");
    const legacyJoined = pieces.length > 1 && pieces.every((p) => /^[a-z][a-z0-9+.-]*:\/\//i.test(p));
    for (const p of legacyJoined ? pieces : [raw]) if (p) webSeeds.push(p);
  }
  const xl = params.get("xl");
  const out: ParsedMagnet = {
    name: params.get("dn") ?? undefined,
    trackers: params.getAll("tr"),
    webSeeds,
    length: xl ? Number(xl) : undefined,
  };
  if (infoHashHex) out.infoHashHex = infoHashHex;
  if (infoHashV2Hex) out.infoHashV2Hex = infoHashV2Hex;
  return out;
}
