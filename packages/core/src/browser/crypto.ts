/**
 * Browser-side hashing helpers (PRD §5.3/§6): SHA-256 for file verification,
 * SHA-1 for the v1 BitTorrent infohash, on top of WebCrypto.
 *
 * The digest implementation is injectable (`Digest`), so tests or environments
 * without `crypto.subtle` (e.g. plain-node consumers) can plug in their own.
 */

export type DigestAlgorithm = "SHA-1" | "SHA-256";

export type Digest = (
  algorithm: DigestAlgorithm,
  data: Uint8Array | ArrayBuffer | string,
) => Promise<string>;

/** Default provider: WebCrypto via `globalThis.crypto.subtle`. */
export const webCryptoDigest: Digest = async (algorithm, data) => {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("WebCrypto unavailable (crypto.subtle missing)");
  }
  const bytes =
    typeof data === "string"
      ? new TextEncoder().encode(data)
      : data instanceof ArrayBuffer
        ? new Uint8Array(data)
        : data;
  // WebCrypto requires an ArrayBuffer-backed view; copy detached/plain views.
  const buf = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  const out = await subtle.digest(algorithm, buf);
  let hex = "";
  const view = new Uint8Array(out);
  for (const b of view) hex += b.toString(16).padStart(2, "0");
  return hex;
};

let activeDigest: Digest = webCryptoDigest;

/** Override the digest implementation (e.g. node:crypto in node contexts). */
export function setDigest(impl: Digest): void {
  activeDigest = impl;
}

export function sha256Hex(data: Uint8Array | ArrayBuffer | string): Promise<string> {
  return activeDigest("SHA-256", data);
}

export function sha1Hex(data: Uint8Array | ArrayBuffer | string): Promise<string> {
  return activeDigest("SHA-1", data);
}

/** Streaming SHA-256 of a browser `File`/`Blob` (whole-buffer WebCrypto). */
export async function sha256Blob(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  return sha256Hex(buf);
}