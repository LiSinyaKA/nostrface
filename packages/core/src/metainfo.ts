/**
 * BEP-3 metainfo (.torrent) creation, v1 infohash (SHA-1 of the bencoded
 * info dict) and magnet URI build/parse, plus BEP-19 web seeds (`url-list`).
 *
 * Kept dependency-free on purpose (PRD §8 "Torrent"): just enough of the
 * protocol to publish verifiable magnets and hand them to any torrent client.
 */

import { createHash } from "node:crypto";
import { BencodeDict, bencode, bencodeRawString } from "./bencode.js";
import { createMagnet } from "./magnet-uri.js";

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

/** Full .torrent file content (bencoded metainfo). */
export function createMetainfo(options: MetainfoOptions): Buffer {
  const root = new BencodeDict();
  root.set("info", createInfoDict(options));
  if (options.comment) root.set("comment", options.comment);
  if (options["created by"]) root.set("created by", options["created by"]);
  return bencode(root);
}

/** v1 infohash: SHA-1 over the bencoded info dict, lowercase hex. */
export function computeInfoHash(options: MetainfoOptions): string {
  return createHash("sha1").update(bencode(createInfoDict(options))).digest("hex");
}

export {
  createMagnet,
  parseMagnet,
  BTMH_SHA256_PREFIX,
  type MagnetOptions,
  type ParsedMagnet,
} from "./magnet-uri.js";
export { DEFAULT_TRACKERS, resolveTrackers, type ResolveTrackersOptions } from "./trackers.js";

/** Convenience: build metainfo + infohash + magnet in one shot. */
export function buildTorrent(options: MetainfoOptions): {
  metainfo: Buffer;
  infoHashHex: string;
  magnet: string;
} {
  const metainfo = createMetainfo(options);
  const infoHashHex = computeInfoHash(options);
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