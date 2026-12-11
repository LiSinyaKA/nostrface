/**
 * BEP-3 metainfo (.torrent) creation, v1 infohash (SHA-1 of the bencoded
 * info dict) and magnet URI build/parse, plus BEP-19 web seeds (`url-list`).
 *
 * Kept dependency-free on purpose (PRD §8 "Torrent"): just enough of the
 * protocol to publish verifiable magnets and hand them to any torrent client.
 */

import { createHash } from "node:crypto";
import { BencodeDict, bencode, bencodeRawString } from "./bencode.js";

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
    webSeeds: (params.get("ws") ?? "").split(",").filter(Boolean),
    length: xl ? Number(xl) : undefined,
  };
}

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