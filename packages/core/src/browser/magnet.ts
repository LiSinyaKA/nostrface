/**
 * BEP-3 metainfo + magnet, browser-safe (main entry): pure logic plus
 * WebCrypto-based v1 infohash (SHA-1) and metainfo bytes as Uint8Array.
 * The node-flavored variants (node:crypto SHA-1, Buffer output, fs streaming)
 * live in ../metainfo.ts and are exported from the `@openweights/core/node`
 * subpath.
 */

import { BencodeDict, bencode, bencodeRawString, bytesToHex } from "./bencode.js";
import { sha1Hex } from "./crypto.js";

export interface MetainfoFile {
  /** POSIX-style relative path inside the torrent */
  path: string;
  length: number;
}

export interface MetainfoOptions {
  name: string;
  files: MetainfoFile[];
  pieceLength: number;
  /** BEP-19 web seed URLs */
  urlList?: string[];
  comment?: string;
  "created by"?: string;
  private?: boolean;
}

/** Build the `info` dictionary. Key order is irrelevant (bencode sorts), but
 *  the encoder sorts deterministically so the infohash is reproducible. */
export function createInfoDict(options: MetainfoOptions): BencodeDict {
  if (!options.files || options.files.length === 0) {
    throw new Error("metainfo: at least one file is required");
  }
  const info = new BencodeDict();
  if (options.files.length === 1) {
    // single-file torrent: `length` instead of `files`
    info.set("length", options.files[0].length);
  } else {
    info.set(
      "files",
      options.files.map((f) => {
        const d = new BencodeDict();
        d.set("path", f.path.split("/"));
        d.set("length", f.length);
        return d;
      }),
    );
  }
  info.set("name", options.name);
  info.set("piece length", options.pieceLength);
  if (options.urlList && options.urlList.length > 0) {
    info.set("url-list", options.urlList); // BEP-19 web seeds
  }
  if (options.private) info.set("private", 1);
  // `pieces` must be present for a complete info dict; placeholder bytes are
  // fine for hashing (real piece hashes are filled in by the seeder tool).
  // Pre-bencode with the "20:" length prefix: a bare Uint8Array would be
  // emitted as-is and produce invalid bencode.
  info.set("pieces", bencodeRawString(new Uint8Array(20)));
  return info;
}

/** Full .torrent file content (bencoded metainfo), browser-safe bytes. */
export function createMetainfoBytes(options: MetainfoOptions): Uint8Array {
  const root = new BencodeDict();
  root.set("info", createInfoDict(options));
  if (options.comment) root.set("comment", options.comment);
  if (options["created by"]) root.set("created by", options["created by"]);
  return bencode(root);
}

/** v1 infohash: SHA-1 over the bencoded info dict, lowercase hex. */
export async function computeInfoHashAsync(
  options: MetainfoOptions,
): Promise<string> {
  return sha1Hex(bencode(createInfoDict(options)));
}

export interface MagnetOptions {
  infoHashHex: string;
  name?: string;
  trackers?: string[];
  /** BEP-19 web seeds */
  webSeeds?: string[];
  /** exact file length (xl) */
  length?: number;
}

export function createMagnet(options: MagnetOptions): string {
  const hex = options.infoHashHex.toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(hex)) {
    throw new Error(`createMagnet: invalid v1 infohash "${options.infoHashHex}"`);
  }
  // Build the query string manually: URLSearchParams would percent-encode the
  // colons/slashes of `urn:btih:` and tracker URLs, which conventional magnet
  // URIs keep raw.
  const parts: string[] = [`xt=urn:btih:${hex}`];
  if (options.name) parts.push(`dn=${encodeURIComponent(options.name)}`);
  for (const tr of options.trackers ?? []) parts.push(`tr=${encodeURIComponent(tr)}`);
  if (options.webSeeds && options.webSeeds.length > 0) {
    parts.push(`ws=${options.webSeeds.map((w) => encodeURIComponent(w)).join(",")}`);
  }
  if (options.length !== undefined) parts.push(`xl=${options.length}`);
  return `magnet:?${parts.join("&")}`;
}

export interface ParsedMagnet {
  infoHashHex: string;
  name?: string;
  trackers: string[];
  webSeeds: string[];
  length?: number;
}

export function parseMagnet(uri: string): ParsedMagnet {
  const prefix = "magnet:?";
  if (!uri.startsWith(prefix)) throw new Error("parseMagnet: not a magnet URI");
  const params = new URLSearchParams(uri.slice(prefix.length));
  const xt = params.get("xt");
  if (!xt) throw new Error("parseMagnet: missing xt");
  if (!xt.startsWith("urn:btih:")) {
    throw new Error(`parseMagnet: unsupported xt "${xt}" (only urn:btih v1)`);
  }
  const hex = xt.slice("urn:btih:".length);
  if (!/^[0-9a-fA-F]{40}$/.test(hex)) {
    throw new Error("parseMagnet: invalid infohash (expected 40 hex chars)");
  }
  const xl = params.get("xl");
  return {
    infoHashHex: hex.toLowerCase(),
    name: params.get("dn") ?? undefined,
    trackers: params.getAll("tr"),
    webSeeds: (params.get("ws") ?? "").split(",").map(decodeURIComponentSafe).filter(Boolean),
    length: xl ? Number(xl) : undefined,
  };
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Convenience: metainfo bytes + infohash + magnet in one async shot. */
export async function buildTorrentAsync(options: MetainfoOptions): Promise<{
  metainfo: Uint8Array;
  infoHashHex: string;
  magnet: string;
}> {
  const metainfo = createMetainfoBytes(options);
  const infoHashHex = await computeInfoHashAsync(options);
  const magnet = createMagnet({
    infoHashHex,
    name: options.name,
    webSeeds: options.urlList,
    length:
      options.files.length === 1
        ? options.files[0].length
        : options.files.reduce((s, f) => s + f.length, 0),
  });
  return { metainfo, infoHashHex, magnet };
}

/** Convenience sync re-export so consumers can hex-dump browser metainfo. */
export { bytesToHex };