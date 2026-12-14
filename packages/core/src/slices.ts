/**
 * Deterministic BEP-47/52 piece-aligned slice partitioning & decentralized
 * replication coverage computation (browser-safe, zero central coordinator).
 *
 * Because BEP-47 aligns every file in a multi-file hybrid torrent to a piece
 * boundary and BEP-52 orders files bytewise per path component (`file tree`
 * traversal order), grouping consecutive files into ~8 GiB buckets yields
 * contiguous, non-overlapping piece ranges (`s00`, `s01`, …) that any small-disk
 * node can independently pull and seed in standard BitTorrent.
 */

import type { ParsedModelFile } from "./nip35.js";
import type { ParsedSeedingStatus } from "./social.js";

/** Target slice size: 8 GiB (~7.5–8.5 GB per bucket for multi-shard LLMs). */
export const DEFAULT_SLICE_TARGET_BYTES = 8 * 1024 ** 3;

export interface ModelSlice {
  /** Zero-padded deterministic slice identifier, e.g. "s00", "s01", "s12". */
  id: string;
  /** Zero-based slice index. */
  index: number;
  /** Files belonging to this slice, in canonical BEP-52 file-tree order. */
  files: ParsedModelFile[];
  /** Sum of real file bytes in this slice. */
  totalSize: number;
}

export interface SliceReplicationRow {
  slice: ModelSlice;
  /** Tracker-reported full seeders (or full-archive Nostr seeders, whichever is higher). */
  fullSeeders: number;
  /** Distinct Nostr pubkeys announcing partial seeding of this specific slice. */
  partialSeeders: number;
  /** Total seeders able to serve every byte of this slice (`fullSeeders + partialSeeders`). */
  totalSeeders: number;
}

export interface SliceCoverageSummary {
  slices: SliceReplicationRow[];
  totalSlices: number;
  coveredSlices: number;
  coveragePct: number;
  fullNodes: number;
  partialNodes: number;
  minReplication: number;
}

const textEncoder = new TextEncoder();

function compareByteArrays(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

/** Browser-safe BEP-52 component-wise UTF-8 path comparator (matches hybrid.ts). */
function compareFileTreePaths(a: string, b: string): number {
  const ca = a.split("/");
  const cb = b.split("/");
  const n = Math.min(ca.length, cb.length);
  for (let i = 0; i < n; i++) {
    const d = compareByteArrays(textEncoder.encode(ca[i]), textEncoder.encode(cb[i]));
    if (d !== 0) return d;
  }
  return ca.length - cb.length;
}

export function formatSliceId(index: number): string {
  return `s${String(index).padStart(2, "0")}`;
}

/** Normalize user input (`s03`, `S3`, `3`) to canonical `"s03"`; returns null if invalid. */
export function normalizeSliceId(raw: string): string | null {
  const m = raw.trim().match(/^s?(\d+)$/i);
  if (!m) return null;
  const idx = Number(m[1]);
  if (!Number.isSafeInteger(idx) || idx < 0 || idx > 9999) return null;
  return formatSliceId(idx);
}

/**
 * Deterministically partition a model's file list into piece-aligned ~8 GiB slices
 * purely from its `kind:2003` `file` tags (zero central server or coordinator).
 */
export function partitionModelSlices(
  files: readonly ParsedModelFile[],
  targetBytes: number = DEFAULT_SLICE_TARGET_BYTES,
): ModelSlice[] {
  if (files.length === 0) return [];
  const cap = Number.isFinite(targetBytes) && targetBytes > 0 ? targetBytes : DEFAULT_SLICE_TARGET_BYTES;
  const sorted = [...files].sort((a, b) => compareFileTreePaths(a.name, b.name));

  const slices: ModelSlice[] = [];
  let curFiles: ParsedModelFile[] = [];
  let curSize = 0;

  const flush = () => {
    if (curFiles.length === 0) return;
    const index = slices.length;
    slices.push({
      id: formatSliceId(index),
      index,
      files: curFiles,
      totalSize: curSize,
    });
    curFiles = [];
    curSize = 0;
  };

  for (const f of sorted) {
    const sz = Number.isFinite(f.size) && f.size > 0 ? f.size : 0;
    if (curFiles.length > 0 && curSize + sz > cap) {
      flush();
    }
    curFiles.push(f);
    curSize += sz;
  }
  flush();
  return slices;
}

/** Find a slice by id (`s03`, `s3`, or `3`). */
export function findSlice(slices: readonly ModelSlice[], rawId: string): ModelSlice | null {
  const norm = normalizeSliceId(rawId);
  if (!norm) return null;
  return slices.find((s) => s.id === norm) ?? null;
}

/**
 * Compute decentralized slice replication coverage by combining tracker-scraped
 * full seeders with voluntary signed Nostr `kind:2005` seeding announcements
 * (full seeders have `slices: []`; partial slice nodes tag `["slice", "s03"]`).
 */
export function computeSliceCoverage(
  slices: readonly ModelSlice[],
  trackerSeeders: number,
  statuses: readonly ParsedSeedingStatus[] = [],
  maxAgeSeconds: number = 7 * 86400,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): SliceCoverageSummary {
  const cutoff = maxAgeSeconds > 0 ? nowSeconds - maxAgeSeconds : 0;
  // Keep newest status event per pubkey so a node updating its slice list doesn't double count.
  const latestByPubkey = new Map<string, ParsedSeedingStatus>();
  for (const st of statuses) {
    if (cutoff > 0 && st.event.created_at < cutoff) continue;
    const pk = st.event.pubkey.toLowerCase();
    const prev = latestByPubkey.get(pk);
    if (!prev || st.event.created_at > prev.event.created_at) {
      latestByPubkey.set(pk, st);
    }
  }

  const validSliceIds = new Set(slices.map((s) => s.id));
  const fullPubkeys = new Set<string>();
  const partialPubkeys = new Set<string>();
  const partialBySlice = new Map<string, Set<string>>();

  for (const [pk, st] of latestByPubkey) {
    const claimed = (st.slices ?? [])
      .map((s) => normalizeSliceId(s))
      .filter((s): s is string => s !== null && validSliceIds.has(s));
    if (claimed.length === 0) {
      fullPubkeys.add(pk);
    } else {
      partialPubkeys.add(pk);
      for (const sid of claimed) {
        let set = partialBySlice.get(sid);
        if (!set) {
          set = new Set<string>();
          partialBySlice.set(sid, set);
        }
        set.add(pk);
      }
    }
  }

  const fullNodes = Math.max(0, Math.floor(trackerSeeders), fullPubkeys.size);
  const rows: SliceReplicationRow[] = slices.map((slice) => {
    const partialSeeders = partialBySlice.get(slice.id)?.size ?? 0;
    return {
      slice,
      fullSeeders: fullNodes,
      partialSeeders,
      totalSeeders: fullNodes + partialSeeders,
    };
  });

  const totalSlices = rows.length;
  const coveredSlices = rows.filter((r) => r.totalSeeders > 0).length;
  const coveragePct = totalSlices > 0 ? Math.round((coveredSlices / totalSlices) * 100) : 0;
  const minReplication = totalSlices > 0 ? Math.min(...rows.map((r) => r.totalSeeders)) : 0;

  return {
    slices: rows,
    totalSlices,
    coveredSlices,
    coveragePct,
    fullNodes,
    partialNodes: partialPubkeys.size,
    minReplication,
  };
}
