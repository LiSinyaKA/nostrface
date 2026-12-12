/**
 * BEP-3 metainfo + magnet, browser-safe (main entry): pure logic plus
 * WebCrypto-based v1 infohash (SHA-1) and metainfo bytes as Uint8Array.
 * The node-flavored variants (node:crypto SHA-1, Buffer output, fs streaming)
 * live in ../metainfo.ts and are exported from the `@openweights/core/node`
 * subpath.
 */

import { BencodeDict, bencode, bencodeRawString, bytesToHex } from "./bencode.js";
import { sha1Hex } from "./crypto.js";
import { createMagnet } from "../magnet-uri.js";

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

export {
  createMagnet,
  parseMagnet,
  BTMH_SHA256_PREFIX,
  type MagnetOptions,
  type ParsedMagnet,
} from "../magnet-uri.js";
export { DEFAULT_TRACKERS, resolveTrackers, type ResolveTrackersOptions } from "../trackers.js";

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