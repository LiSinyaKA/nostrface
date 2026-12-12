/**
 * NIP-35 schema extensions (type/revision/upstream/format/size/tracker/
 * btmh/pieces root/flat webseeds), title interop, format detection, and
 * kind-2005 tracker-scrape health events.
 */
import { describe, it, expect } from "vitest";
import { finalizeEvent, generateSecretKey } from "nostr-tools";

import {
  buildModelTags,
  createModelEvent,
  detectFormats,
  parseModelEvent,
  MODEL_EVENT_KIND,
} from "../src/nip35.js";
import {
  classifyHealth,
  createSwarmHealthEvent,
  latestSwarmHealth,
  parseSwarmHealthEvent,
  HEALTH_THRESHOLDS,
  SWARM_HEALTH_KIND,
} from "../src/health.js";
import { createSeedingStatusEvent } from "../src/social.js";
import * as browserEntry from "../src/index.js";
import * as nodeEntry from "../src/node.js";
import { DEFAULT_TRACKERS } from "../src/trackers.js";

const sk = generateSecretKey();
const v1 = "c".repeat(40);
const v2 = "d".repeat(64);
const root = "e".repeat(64);

const full = {
  title: "FineWeb sample",
  modelId: "HuggingFaceFW/fineweb",
  infoHashHex: v1,
  infoHashV2Hex: v2,
  type: "dataset" as const,
  revision: "0123456789abcdef0123456789abcdef01234567",
  upstream: "https://huggingface.co/datasets/HuggingFaceFW/fineweb",
  formats: ["parquet"],
  totalSize: 3000,
  trackers: [...DEFAULT_TRACKERS],
  files: [
    { name: "data/train-0.parquet", size: 1000, sha256: "a".repeat(64), piecesRoot: root },
    { name: "README.md", size: 2000 },
  ],
  webSeeds: ["https://mirror.example/fineweb/"],
  flatWebSeeds: ["https://huggingface.co/datasets/HuggingFaceFW/fineweb/resolve/0123456789abcdef0123456789abcdef01234567/"],
  createdAt: 1_700_000_000,
};

describe("kind-2003 schema extensions", () => {
  it("emits every new tag", () => {
    const tags = buildModelTags(full);
    const get = (n: string) => tags.filter((t) => t[0] === n);
    expect(get("title")).toEqual([["title", "FineWeb sample"]]);
    expect(get("t")).toEqual([["t", "FineWeb sample"]]); // legacy, this release
    expect(get("i")).toEqual([["i", `btmh:1220${v2}`]]);
    expect(get("type")).toEqual([["type", "dataset"]]);
    expect(get("revision")[0][1]).toBe(full.revision);
    expect(get("upstream")[0][1]).toBe(full.upstream);
    expect(get("format")).toEqual([["format", "parquet"]]);
    expect(get("size")).toEqual([["size", "3000"]]);
    expect(get("tracker").map((t) => t[1])).toEqual([...DEFAULT_TRACKERS]);
    expect(get("file")).toEqual([
      ["file", "data/train-0.parquet", "1000", root],
      ["file", "README.md", "2000"],
    ]);
    expect(get("webseed")).toEqual([
      ["webseed", "https://mirror.example/fineweb/"],
      ["webseed", full.flatWebSeeds[0], "flat"],
    ]);
  });

  it("round-trips through parseModelEvent", () => {
    const p = parseModelEvent(createModelEvent(full, sk))!;
    expect(p).not.toBeNull();
    expect(p.title).toBe("FineWeb sample");
    expect(p.infoHashHex).toBe(v1);
    expect(p.infoHashV2).toBe(v2);
    expect(p.type).toBe("dataset");
    expect(p.revision).toBe(full.revision);
    expect(p.upstream).toBe(full.upstream);
    expect(p.formats).toEqual(["parquet"]);
    expect(p.totalSize).toBe(3000);
    expect(p.trackers).toEqual([...DEFAULT_TRACKERS]);
    expect(p.files[0]).toEqual({ name: "data/train-0.parquet", size: 1000, sha256: "a".repeat(64), piecesRoot: root });
    expect(p.files[1]).toEqual({ name: "README.md", size: 2000 });
    expect(p.webSeeds).toEqual([full.webSeeds[0], full.flatWebSeeds[0]]);
    expect(p.webSeedEntries).toEqual([
      { url: full.webSeeds[0], flat: false },
      { url: full.flatWebSeeds[0], flat: true },
    ]);
  });

  it("defaults: type model, totalSize = sum of files, empty lists", () => {
    const p = parseModelEvent(
      createModelEvent({ title: "x", modelId: "a/b", infoHashHex: v1, files: [{ name: "a", size: 5 }, { name: "b", size: 7 }] }, sk),
    )!;
    expect(p.type).toBe("model");
    expect(p.event.tags).toContainEqual(["type", "model"]);
    expect(p.totalSize).toBe(12);
    expect(p.formats).toEqual([]);
    expect(p.trackers).toEqual([]);
    expect(p.infoHashV2).toBeUndefined();
    expect(p.revision).toBeUndefined();
  });

  it("parses legacy events (title only in `t`, no new tags)", () => {
    const legacy = finalizeEvent(
      {
        kind: MODEL_EVENT_KIND,
        created_at: 1_600_000_000,
        content: "",
        tags: [
          ["t", "Old Model"],
          ["d", "old/model"],
          ["x", v1],
          ["file", "m.gguf", "10"],
          ["webseed", "http://seed/"],
        ],
      },
      sk,
    );
    const p = parseModelEvent(legacy)!;
    expect(p.title).toBe("Old Model");
    expect(p.type).toBe("model");
    expect(p.totalSize).toBe(10);
    expect(p.webSeedEntries).toEqual([{ url: "http://seed/", flat: false }]);
  });

  it("prefers NIP-35 `title` over `t` and ignores unknown types", () => {
    const ev = finalizeEvent(
      {
        kind: MODEL_EVENT_KIND,
        created_at: 1,
        content: "",
        tags: [
          ["t", "llm"],
          ["title", "Real Title"],
          ["d", "a/b"],
          ["x", v1],
          ["type", "weird"],
          ["size", "nope"],
          ["i", "imdb:tt0000"],
        ],
      },
      sk,
    );
    const p = parseModelEvent(ev)!;
    expect(p.title).toBe("Real Title");
    expect(p.type).toBe("model");
    expect(p.totalSize).toBe(0);
    expect(p.infoHashV2).toBeUndefined();
  });

  it("validates new inputs", () => {
    expect(() => buildModelTags({ ...full, infoHashV2Hex: "zz" })).toThrow(/v2/);
    expect(() => buildModelTags({ ...full, type: "movie" as never })).toThrow(/type/);
    expect(() => buildModelTags({ ...full, totalSize: -1 })).toThrow(/totalSize/);
    expect(() =>
      buildModelTags({ ...full, files: [{ name: "a", size: 1, piecesRoot: "x" }] }),
    ).toThrow(/pieces root/);
  });
});

describe("detectFormats", () => {
  it("maps extensions, ignores configs for models", () => {
    expect(
      detectFormats(["config.json", "model-00001.safetensors", "tokenizer.json", "README.md", ".gitattributes", "m.Q4_K_M.gguf"]),
    ).toEqual(["gguf", "safetensors"]);
    expect(detectFormats(["data/train.parquet", "meta.json", "x.jsonl.gz", "y.csv"], "dataset")).toEqual([
      "csv",
      "json",
      "jsonl",
      "parquet",
    ]);
    expect(detectFormats(["noext", "weird.xyz"])).toEqual([]);
  });
});

describe("swarm health", () => {
  it("classifyHealth uses OpenFace thresholds (3 / 10)", () => {
    expect(HEALTH_THRESHOLDS).toEqual({ vulnerable: 3, immortal: 10 });
    expect(classifyHealth(0)).toBe("endangered");
    expect(classifyHealth(2)).toBe("endangered");
    expect(classifyHealth(3)).toBe("vulnerable");
    expect(classifyHealth(9)).toBe("vulnerable");
    expect(classifyHealth(10)).toBe("immortal");
    expect(classifyHealth(NaN)).toBe("endangered");
  });

  it("builds + parses kind-2005 tracker-scrape events", () => {
    const ev = createSwarmHealthEvent(
      { infoHashHex: v1, infoHashV2Hex: v2, modelId: "a/b", seeders: 4, leechers: 2, completed: 99, trackers: ["udp://t:1"], createdAt: 10 },
      sk,
    );
    expect(ev.kind).toBe(SWARM_HEALTH_KIND);
    expect(ev.tags).toContainEqual(["source", "tracker-scrape"]);
    const p = parseSwarmHealthEvent(ev)!;
    expect(p).toMatchObject({
      infoHashHex: v1,
      infoHashV2Hex: v2,
      modelId: "a/b",
      seeders: 4,
      leechers: 2,
      completed: 99,
      trackers: ["udp://t:1"],
      scrapedAt: 10,
      health: "vulnerable",
    });
  });

  it("rejects plain seeding statuses, tampered and malformed reports", () => {
    expect(parseSwarmHealthEvent(createSeedingStatusEvent({ infoHashHex: v1, modelId: "a/b" }, sk))).toBeNull();
    const ev = createSwarmHealthEvent({ infoHashHex: v1, seeders: 1, leechers: 0, completed: 0 }, sk);
    // JSON round-trip drops nostr-tools' cached verification symbol
    const wire = JSON.parse(JSON.stringify(ev));
    expect(parseSwarmHealthEvent({ ...wire, tags: ev.tags.map((t) => (t[0] === "seeders" ? ["seeders", "50"] : t)) })).toBeNull();
    const bad = finalizeEvent(
      { kind: 2005, created_at: 1, content: "", tags: [["x", v1], ["source", "tracker-scrape"], ["seeders", "x"], ["leechers", "0"], ["completed", "0"]] },
      sk,
    );
    expect(parseSwarmHealthEvent(bad)).toBeNull();
    expect(() => createSwarmHealthEvent({ infoHashHex: v1, seeders: -1, leechers: 0, completed: 0 }, sk)).toThrow();
  });

  it("latestSwarmHealth keeps the newest trusted report per infohash", () => {
    const other = generateSecretKey();
    const a = createSwarmHealthEvent({ infoHashHex: v1, seeders: 1, leechers: 0, completed: 0, createdAt: 100 }, sk);
    const b = createSwarmHealthEvent({ infoHashHex: v1, seeders: 12, leechers: 0, completed: 0, createdAt: 200 }, sk);
    const c = createSwarmHealthEvent({ infoHashHex: v1, seeders: 500, leechers: 0, completed: 0, createdAt: 300 }, other);
    expect(latestSwarmHealth([a, b, c]).get(v1)!.seeders).toBe(500);
    const trusted = latestSwarmHealth([a, b, c], { trustedPubkeys: [a.pubkey] });
    expect(trusted.get(v1)!.seeders).toBe(12);
    expect(trusted.get(v1)!.health).toBe("immortal");
  });

  it("is exported from both the browser and node entry points", () => {
    for (const m of [browserEntry, nodeEntry] as Record<string, unknown>[]) {
      for (const name of ["classifyHealth", "parseSwarmHealthEvent", "createSwarmHealthEvent", "latestSwarmHealth", "detectFormats", "DEFAULT_TRACKERS", "parseMagnet", "createMagnet"]) {
        expect(typeof m[name], name).not.toBe("undefined");
      }
    }
    expect(typeof (nodeEntry as Record<string, unknown>).createHybridTorrent).toBe("function");
  });
});
