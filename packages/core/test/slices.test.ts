import { describe, it, expect } from "vitest";
import { generateSecretKey } from "nostr-tools";
import {
  computeSliceCoverage,
  createSeedingStatusEvent,
  findSlice,
  normalizeSliceId,
  parseSeedingStatusEvent,
  partitionModelSlices,
  type ParsedModelFile,
} from "../src/index.js";

const GiB = 1024 ** 3;

describe("BEP-47/52 deterministic slice partitioning", () => {
  it("partitions a multi-shard 64 GiB model into contiguous ~8 GiB slices in file-tree order", () => {
    const files: ParsedModelFile[] = [
      { name: "README.md", size: 4096 },
      { name: "config.json", size: 1024 },
      // 14 shards × ~4.6 GiB each (mirrors jondurbin/bagel-34b-v0.2)
      ...Array.from({ length: 14 }, (_, i) => ({
        name: `model-${String(i + 1).padStart(5, "0")}-of-00014.safetensors`,
        size: Math.round(4.6 * GiB),
      })),
      { name: "tokenizer.json", size: 2 * 1024 * 1024 },
    ];

    const slices = partitionModelSlices(files, 8 * GiB);
    expect(slices.length).toBeGreaterThanOrEqual(8);
    expect(slices[0].id).toBe("s00");
    // Every original file appears in exactly one slice
    const flattened = slices.flatMap((s) => s.files.map((f) => f.name));
    expect(flattened).toHaveLength(files.length);
    expect(new Set(flattened).size).toBe(files.length);
    // Deterministic across shuffled input orders
    const reversed = partitionModelSlices([...files].reverse(), 8 * GiB);
    expect(reversed.map((s) => ({ id: s.id, files: s.files.map((f) => f.name) }))).toEqual(
      slices.map((s) => ({ id: s.id, files: s.files.map((f) => f.name) })),
    );
  });

  it("handles oversized single files (>8 GiB) in their own slice and normalizes slice ids", () => {
    const files: ParsedModelFile[] = [
      { name: "a.json", size: 100 },
      { name: "huge.gguf", size: 22 * GiB },
      { name: "z.txt", size: 50 },
    ];
    const slices = partitionModelSlices(files, 8 * GiB);
    expect(slices.map((s) => s.id)).toEqual(["s00", "s01", "s02"]);
    expect(slices[1].files[0].name).toBe("huge.gguf");
    expect(normalizeSliceId("s1")).toBe("s01");
    expect(normalizeSliceId("1")).toBe("s01");
    expect(normalizeSliceId("S02")).toBe("s02");
    expect(normalizeSliceId("nope")).toBeNull();
    expect(findSlice(slices, "1")?.id).toBe("s01");
    expect(findSlice(slices, "s99")).toBeNull();
  });

  it("computes decentralized slice coverage from tracker seeders + signed Nostr kind:2005 slice statuses", () => {
    const files: ParsedModelFile[] = [
      { name: "shard-1.safetensors", size: 6 * GiB },
      { name: "shard-2.safetensors", size: 6 * GiB },
      { name: "shard-3.safetensors", size: 6 * GiB },
    ];
    const slices = partitionModelSlices(files, 8 * GiB);
    expect(slices.map((s) => s.id)).toEqual(["s00", "s01", "s02"]);

    const now = 1_800_000_000;
    const hash = "a".repeat(40);
    const sk1 = generateSecretKey();
    const sk2 = generateSecretKey();
    const sk3 = generateSecretKey();

    // Node 1 seeds s00 + s01; Node 2 seeds s01 + s02; Node 3 is a stale status (>7d old)
    const st1 = parseSeedingStatusEvent(
      createSeedingStatusEvent({ infoHashHex: hash, modelId: "org/m", slices: ["s00", "s1"], createdAt: now - 60 }, sk1),
    )!;
    const st2 = parseSeedingStatusEvent(
      createSeedingStatusEvent({ infoHashHex: hash, modelId: "org/m", slices: ["s01", "s02"], createdAt: now - 30 }, sk2),
    )!;
    const st3Stale = parseSeedingStatusEvent(
      createSeedingStatusEvent({ infoHashHex: hash, modelId: "org/m", createdAt: now - 10 * 86400 }, sk3),
    )!;

    expect(st1.slices).toEqual(["s00", "s01"]);
    expect(st2.slices).toEqual(["s01", "s02"]);
    expect(st3Stale.slices).toEqual([]);

    // With 0 full tracker seeders, 2 partial nodes still give 100% coverage (min 1x)!
    const cov = computeSliceCoverage(slices, 0, [st1, st2, st3Stale], 7 * 86400, now);
    expect(cov.totalSlices).toBe(3);
    expect(cov.coveredSlices).toBe(3);
    expect(cov.coveragePct).toBe(100);
    expect(cov.fullNodes).toBe(0);
    expect(cov.partialNodes).toBe(2);
    expect(cov.minReplication).toBe(1);
    expect(cov.slices.map((r) => r.totalSeeders)).toEqual([1, 2, 1]);
  });
});
