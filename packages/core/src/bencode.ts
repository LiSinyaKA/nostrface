/**
 * Minimal bencoder (BEP-3) sufficient for .torrent metainfo creation and
 * infohash computation. Strings and raw byte strings (Uint8Array) are kept
 * distinct: `string` is UTF-8 encoded with a length prefix, `Uint8Array` is
 * emitted as-is (pre-bencoded content).
 */

export class BencodeDict {
  entries: [string, Bencodable][] = [];

  set(key: string, value: Bencodable): this {
    const existing = this.entries.find((e) => e[0] === key);
    if (existing) existing[1] = value;
    else this.entries.push([key, value]);
    return this;
  }

  get(key: string): Bencodable | undefined {
    return this.entries.find((e) => e[0] === key)?.[1];
  }
}

export type Bencodable =
  | number
  | string
  | Uint8Array
  | Bencodable[]
  | BencodeDict;

function assertInteger(n: number): void {
  if (!Number.isInteger(n)) {
    throw new Error(`bencode: non-integer number ${n}`);
  }
}

function concatBuffers(parts: Buffer[]): Buffer {
  // Buffer.concat's generic Buffer<ArrayBuffer> typing rejects the
  // Buffer<ArrayBufferLike> results of recursive bencode() calls; the cast is
  // safe because every part is a freshly allocated non-shared buffer.
  return Buffer.concat(parts as unknown as Parameters<typeof Buffer.concat>[0]);
}

/** Pre-bencode a raw byte string as a bencode string (`<len>:<bytes>`).
 *  Use this when setting a Uint8Array value that should be encoded as a
 *  bencode string (e.g. the 20-byte `pieces` placeholder); a bare Uint8Array
 *  is emitted as-is (pre-bencoded content) by `bencode()`. */
export function bencodeRawString(bytes: Uint8Array): Buffer {
  return concatBuffers([
    Buffer.from(`${bytes.byteLength}:`, "utf8"),
    Buffer.from(bytes),
  ]);
}

export function bencode(value: Bencodable): Buffer {
  if (typeof value === "number") {
    assertInteger(value);
    return Buffer.from(`i${value}e`, "utf8");
  }
  if (typeof value === "string") {
    const bytes = Buffer.byteLength(value, "utf8");
    return concatBuffers([
      Buffer.from(`${bytes}:`, "utf8"),
      Buffer.from(value, "utf8"),
    ]);
  }
  if (value instanceof Uint8Array) {
    return Buffer.from(value);
  }
  if (Array.isArray(value)) {
    const parts: Buffer[] = [Buffer.from("l", "utf8")];
    for (const item of value) parts.push(bencode(item));
    parts.push(Buffer.from("e", "utf8"));
    return concatBuffers(parts);
  }
  if (value instanceof BencodeDict) {
    const parts: Buffer[] = [Buffer.from("d", "utf8")];
    // BEP-3: keys sorted as raw (UTF-8) byte strings, not UTF-16 units.
    const sorted = [...value.entries].sort((a, b) => compareUtf8(a[0], b[0]));
    for (const [k, v] of sorted) {
      parts.push(bencode(k));
      parts.push(bencode(v));
    }
    parts.push(Buffer.from("e", "utf8"));
    return concatBuffers(parts);
  }
  throw new Error("bencode: unsupported value type");
}

/** Compare two strings by their UTF-8 byte sequences (bencode key order). */
export function compareUtf8(a: string, b: string): number {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  const n = Math.min(ea.length, eb.length);
  for (let i = 0; i < n; i++) {
    if (ea[i] !== eb[i]) return ea[i] - eb[i];
  }
  return ea.length - eb.length;
}
