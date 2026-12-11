/**
 * Secret-key handling for `ow publish`: accepts `nsec1...` bech32 or raw 64-char hex.
 */

import { nip19 } from "nostr-tools";

export function decodeSecretKey(input: string): Uint8Array {
  const trimmed = input.trim();
  if (trimmed.startsWith("nsec1")) {
    const decoded = nip19.decode(trimmed);
    if (decoded.type !== "nsec" || !(decoded.data instanceof Uint8Array)) {
      throw new Error("decodeSecretKey: not an nsec value");
    }
    return decoded.data;
  }
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    const bytes = new Uint8Array(32);
    for (let i = 0; i < 32; i++) {
      bytes[i] = parseInt(trimmed.slice(i * 2, i * 2 + 2), 16);
    }
    return bytes;
  }
  throw new Error("decodeSecretKey: expected nsec1... or 64-char hex secret key");
}