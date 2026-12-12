/**
 * Browser-safe bencoder (BEP-3) — same semantics as the node version in
 * ../bencode.ts but built on Uint8Array + TextEncoder only, so it runs in any
 * browser without Buffer/polyfills.
 *
 * Strings and raw byte strings (Uint8Array) are kept distinct: `string` is
 * UTF-8 encoded with a length prefix, `Uint8Array` is emitted as-is
 * (pre-bencoded content).
 */

const utf8 = new TextEncoder();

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

function concat(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

/** Pre-bencode a raw byte string as a bencode string (`<len>:<bytes>`).
 *  Use this when setting a Uint8Array value that should be encoded as a
 *  bencode string (e.g. the 20-byte `pieces` placeholder); a bare Uint8Array
 *  is emitted as-is (pre-bencoded content) by `bencode()`. */
export function bencodeRawString(bytes: Uint8Array): Uint8Array {
  return concat([utf8.encode(`${bytes.byteLength}:`), bytes]);
}

export function bencode(value: Bencodable): Uint8Array {
  if (typeof value === "number") {
    assertInteger(value);
    return utf8.encode(`i${value}e`);
  }
  if (typeof value === "string") {
    const bytes = utf8.encode(value);
    return concat([utf8.encode(`${bytes.byteLength}:`), bytes]);
  }
  if (value instanceof Uint8Array) {
    return value;
  }
  if (Array.isArray(value)) {
    const parts: Uint8Array[] = [utf8.encode("l")];
    for (const item of value) parts.push(bencode(item));
    parts.push(utf8.encode("e"));
    return concat(parts);
  }
  if (value instanceof BencodeDict) {
    const parts: Uint8Array[] = [utf8.encode("d")];
    // BEP-3: keys sorted as raw (UTF-8) byte strings, not UTF-16 units.
    const sorted = [...value.entries].sort((a, b) => compareUtf8(a[0], b[0]));
    for (const [k, v] of sorted) {
      parts.push(bencode(k));
      parts.push(bencode(v));
    }
    parts.push(utf8.encode("e"));
    return concat(parts);
  }
  throw new Error("bencode: unsupported value type");
}

/** Lowercase-hex view of a Uint8Array. */
export function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return hex;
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
