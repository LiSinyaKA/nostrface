/**
 * BEP-52 (BitTorrent v2) merkle hashing, streamed.
 *
 * Each file is split into 16 KiB blocks; leaves are SHA-256(block) (the last
 * block may be short and is hashed as-is). Leaves beyond the end of the file
 * are 32 zero bytes. The `pieces root` is the root of the binary tree over
 * the leaves padded to the next power of two. For files larger than one
 * piece, the `piece layers` entry is the concatenation of the per-piece
 * subtree roots (each subtree = pieceLength / 16 KiB leaves); the root over
 * that layer pads with the hash of an all-zero piece subtree.
 *
 * Streaming: only the leaves of the current piece and one 32-byte hash per
 * completed piece are kept in memory, so multi-GB files hash in O(pieces).
 *
 * Node-only (node:crypto, synchronous SHA-256 for throughput).
 */

import { createHash } from "node:crypto";

export const MERKLE_BLOCK_SIZE = 16 * 1024;
const ZERO_LEAF = Buffer.alloc(32);

function sha256(data: Uint8Array): Buffer {
  return createHash("sha256").update(data).digest();
}

function hashPair(a: Uint8Array, b: Uint8Array): Buffer {
  return createHash("sha256").update(a).update(b).digest();
}

/** Smallest power of two >= n (n >= 1). */
export function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/** Root of the merkle tree over `leaves`, padded to `width` (a power of two,
 *  default next power of two of leaves.length) with `pad`. */
export function merkleRoot(
  leaves: Uint8Array[],
  pad: Uint8Array = ZERO_LEAF,
  width: number = nextPowerOfTwo(Math.max(1, leaves.length)),
): Buffer {
  if (width < leaves.length || (width & (width - 1)) !== 0) {
    throw new Error("merkleRoot: width must be a power of two >= leaves.length");
  }
  let layer: Uint8Array[] = leaves.slice();
  let padHash: Uint8Array = pad;
  let w = width;
  while (w > 1) {
    const next: Uint8Array[] = [];
    for (let i = 0; i < w; i += 2) {
      // past the populated region every pair is (pad, pad): stop early
      if (i >= layer.length) break;
      const l = layer[i];
      const r = i + 1 < layer.length ? layer[i + 1] : padHash;
      next.push(hashPair(l, r));
    }
    padHash = hashPair(padHash, padHash);
    layer = next;
    w /= 2;
  }
  return Buffer.from(layer.length > 0 ? layer[0] : padHash);
}

/** Hash of a full piece subtree whose leaves are all zero. */
export function zeroPieceHash(pieceLength: number): Buffer {
  const blocks = pieceLength / MERKLE_BLOCK_SIZE;
  let h: Buffer = Buffer.from(ZERO_LEAF);
  for (let w = blocks; w > 1; w /= 2) h = hashPair(h, h);
  return h;
}

export function assertV2PieceLength(pieceLength: number): void {
  if (
    !Number.isInteger(pieceLength) ||
    pieceLength < MERKLE_BLOCK_SIZE ||
    (pieceLength & (pieceLength - 1)) !== 0
  ) {
    throw new Error(
      `BEP-52: piece length must be a power of two >= ${MERKLE_BLOCK_SIZE} (got ${pieceLength})`,
    );
  }
}

export interface MerkleFileDigest {
  length: number;
  /** 32-byte pieces root; null for empty files (BEP-52 omits it) */
  piecesRoot: Buffer | null;
  /** concatenated piece hashes; null when the file fits in one piece */
  pieceLayer: Buffer | null;
}

/** Incremental BEP-52 hasher for one file. */
export class MerkleFileHasher {
  readonly pieceLength: number;
  private readonly blocksPerPiece: number;
  private readonly block = Buffer.alloc(MERKLE_BLOCK_SIZE);
  private blockFill = 0;
  private leaves: Buffer[] = [];
  private pieceHashes: Buffer[] = [];
  private total = 0;
  private done = false;

  constructor(pieceLength: number) {
    assertV2PieceLength(pieceLength);
    this.pieceLength = pieceLength;
    this.blocksPerPiece = pieceLength / MERKLE_BLOCK_SIZE;
  }

  update(chunk: Uint8Array): this {
    if (this.done) throw new Error("MerkleFileHasher: update after digest");
    let off = 0;
    this.total += chunk.byteLength;
    while (off < chunk.byteLength) {
      const n = Math.min(MERKLE_BLOCK_SIZE - this.blockFill, chunk.byteLength - off);
      this.block.set(chunk.subarray(off, off + n), this.blockFill);
      this.blockFill += n;
      off += n;
      if (this.blockFill === MERKLE_BLOCK_SIZE) this.flushBlock();
    }
    return this;
  }

  private flushBlock(): void {
    this.leaves.push(sha256(this.block.subarray(0, this.blockFill)));
    this.blockFill = 0;
    if (this.leaves.length === this.blocksPerPiece) {
      this.pieceHashes.push(merkleRoot(this.leaves, ZERO_LEAF, this.blocksPerPiece));
      this.leaves = [];
    }
  }

  digest(): MerkleFileDigest {
    if (this.done) throw new Error("MerkleFileHasher: digest called twice");
    this.done = true;
    if (this.blockFill > 0) this.flushBlock();
    if (this.total === 0) return { length: 0, piecesRoot: null, pieceLayer: null };

    if (this.pieceHashes.length === 0) {
      // file smaller than one piece: tree over its own leaves only
      return { length: this.total, piecesRoot: merkleRoot(this.leaves), pieceLayer: null };
    }
    if (this.leaves.length > 0) {
      this.pieceHashes.push(merkleRoot(this.leaves, ZERO_LEAF, this.blocksPerPiece));
      this.leaves = [];
    }
    if (this.pieceHashes.length === 1) {
      return { length: this.total, piecesRoot: this.pieceHashes[0], pieceLayer: null };
    }
    const root = merkleRoot(this.pieceHashes, zeroPieceHash(this.pieceLength));
    return {
      length: this.total,
      piecesRoot: root,
      pieceLayer: Buffer.concat(this.pieceHashes),
    };
  }
}

/** One-shot convenience over an in-memory buffer. */
export function merkleDigest(data: Uint8Array, pieceLength: number): MerkleFileDigest {
  return new MerkleFileHasher(pieceLength).update(data).digest();
}
