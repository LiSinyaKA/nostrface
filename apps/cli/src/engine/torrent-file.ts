/**
 * Byte-exact helpers over bencoded metainfo: locate the raw `info` dict,
 * hash it (v1 SHA-1 / v2 SHA-256), and rewrite the torrent `name` without
 * re-encoding anything else (re-encoding risks key-order / unicode drift
 * that would change the infohash).
 */

import { createHash } from "node:crypto";

/** End offset (exclusive) of the bencoded value starting at `i`. */
export function skipValue(buf: Buffer, i: number): number {
  const c = buf[i];
  if (c === 0x64 /* d */ || c === 0x6c /* l */) {
    i++;
    while (buf[i] !== 0x65) {
      if (i >= buf.length) throw new Error("bencode: unterminated container");
      i = skipValue(buf, i);
    }
    return i + 1;
  }
  if (c === 0x69 /* i */) {
    const end = buf.indexOf(0x65, i);
    if (end < 0) throw new Error("bencode: unterminated int");
    return end + 1;
  }
  const colon = buf.indexOf(0x3a, i);
  if (colon < 0) throw new Error("bencode: bad string");
  const len = Number(buf.subarray(i, colon).toString("ascii"));
  if (!Number.isInteger(len) || len < 0) throw new Error("bencode: bad string length");
  const end = colon + 1 + len;
  if (end > buf.length) throw new Error("bencode: truncated string");
  return end;
}

/** Raw [start, end) ranges of every value in a top-level dict, by key. */
export function dictRanges(buf: Buffer, start = 0): Map<string, [number, number]> {
  if (buf[start] !== 0x64) throw new Error("bencode: not a dict");
  const out = new Map<string, [number, number]>();
  let i = start + 1;
  while (buf[i] !== 0x65) {
    if (i >= buf.length) throw new Error("bencode: unterminated dict");
    const colon = buf.indexOf(0x3a, i);
    const len = Number(buf.subarray(i, colon).toString("ascii"));
    const key = buf.subarray(colon + 1, colon + 1 + len).toString("latin1");
    const vStart = colon + 1 + len;
    const vEnd = skipValue(buf, vStart);
    out.set(key, [vStart, vEnd]);
    i = vEnd;
  }
  return out;
}

export function infoBytesOf(torrent: Buffer): Buffer {
  const r = dictRanges(torrent).get("info");
  if (!r) throw new Error("metainfo has no info dict");
  return torrent.subarray(r[0], r[1]);
}

export function infoHashesOf(torrent: Buffer): { v1: string; v2: string } {
  const info = infoBytesOf(torrent);
  return {
    v1: createHash("sha1").update(info).digest("hex"),
    v2: createHash("sha256").update(info).digest("hex"),
  };
}

function bstr(s: string): Buffer {
  const b = Buffer.from(s, "utf8");
  return Buffer.concat([Buffer.from(b.length + ":", "ascii"), b]);
}

/** Copy of `torrent` whose info.name is `name` (all other bytes untouched). */
export function withTorrentName(torrent: Buffer, name: string): Buffer {
  const [is, ie] = dictRanges(torrent).get("info") ?? [];
  if (is === undefined || ie === undefined) throw new Error("metainfo has no info dict");
  const info = torrent.subarray(is, ie);
  const nr = dictRanges(info).get("name");
  if (!nr) throw new Error("info dict has no name");
  const newInfo = Buffer.concat([info.subarray(0, nr[0]), bstr(name), info.subarray(nr[1])]);
  return Buffer.concat([torrent.subarray(0, is), newInfo, torrent.subarray(ie)]);
}

function decodeBstr(buf: Buffer, i: number): { value: string; end: number } | null {
  const colon = buf.indexOf(0x3a, i);
  if (colon < 0) return null;
  const len = Number(buf.subarray(i, colon).toString("ascii"));
  if (!Number.isInteger(len) || len < 0) return null;
  const start = colon + 1;
  const end = start + len;
  if (end > buf.length) return null;
  return { value: buf.subarray(start, end).toString("utf8"), end };
}

/**
 * Copy of `torrent` whose BEP-47 bare pad entries `[".pad", "<len>"]` inside
 * `info.files` are rewritten to PirateFace PACKING_SPEC v1 indexed paths
 * `[".pad", "<n>-<len>"]` (`n` starting at 1). Leaves `pieces`, `file tree`,
 * `piece layers`, and all real file entries untouched (zero re-hashing).
 */
export function withIndexedPads(torrent: Buffer): Buffer {
  const [is, ie] = dictRanges(torrent).get("info") ?? [];
  if (is === undefined || ie === undefined) throw new Error("metainfo has no info dict");
  const info = torrent.subarray(is, ie);
  const fr = dictRanges(info).get("files");
  if (!fr) return torrent;
  const [fs, fe] = fr;
  if (info[fs] !== 0x6c /* l */) return torrent;

  const chunks: Buffer[] = [];
  let cursor = fs;
  let i = fs + 1;
  let padIndex = 0;

  while (i < fe - 1 && info[i] !== 0x65 /* e */) {
    const itemStart = i;
    const itemEnd = skipValue(info, itemStart);
    if (info[itemStart] === 0x64 /* d */) {
      const fields = dictRanges(info, itemStart);
      const attrR = fields.get("attr");
      const pathR = fields.get("path");
      if (attrR && pathR) {
        const attr = decodeBstr(info, attrR[0]);
        if (attr?.value === "p" && info[pathR[0]] === 0x6c /* l */) {
          const p0 = decodeBstr(info, pathR[0] + 1);
          const p1 = p0 ? decodeBstr(info, p0.end) : null;
          if (
            p0 &&
            p1 &&
            p0.value === ".pad" &&
            /^\d+$/.test(p1.value) &&
            p1.end === pathR[1] - 1 &&
            info[p1.end] === 0x65
          ) {
            padIndex += 1;
            const newPath = Buffer.concat([
              Buffer.from("l4:.pad", "ascii"),
              bstr(`${padIndex}-${p1.value}`),
              Buffer.from("e", "ascii"),
            ]);
            chunks.push(info.subarray(cursor, pathR[0]), newPath);
            cursor = pathR[1];
          }
        }
      }
    }
    i = itemEnd;
  }

  if (padIndex === 0) return torrent;
  chunks.push(info.subarray(cursor, fe));
  const newFiles = Buffer.concat(chunks);
  const newInfo = Buffer.concat([info.subarray(0, fs), newFiles, info.subarray(fe)]);
  return Buffer.concat([torrent.subarray(0, is), newInfo, torrent.subarray(ie)]);
}
