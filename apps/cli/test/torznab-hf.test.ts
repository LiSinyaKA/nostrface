/**
 * Tests for the agent/hosting additions:
 *  - hf-import parser (pure, no network): Hugging Face API JSON -> kind-2003-ready metadata
 *  - Torznab: caps XML, item mapping (magnet/size/pubdate/attrs), q filtering,
 *    live HTTP server end-to-end against a local test relay (XML + JSON modes)
 *  - social commands: kind 2004 comment / 2005 seed-status / 1984 report publish
 */

import { afterEach, describe, expect, it } from "vitest";
import { generateSecretKey } from "nostr-tools";

import {
  buildCapsXml,
  buildSearchXml,
  eventToTorznabItem,
  filterItems,
  runTorznabServer,
  TORZNAB_CATEGORY,
} from "../src/torznab.js";
import {
  detectLicense,
  formatParams,
  parseHfModelApi,
} from "../src/hf.js";
import { runComment, runReport, runSeedStatus } from "../src/social.js";
import { createModelEvent, parseModelEvent } from "@openweights/core/node";

import { makeFixtureDir, startTestRelay, writeModelDir, type TestRelay } from "./helpers.js";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

function capture(): { out: string; write: (s: string) => void } {
  const box: { out: string; write: (s: string) => void } = {
    out: "",
    write: (s: string) => {
      box.out += s;
    },
  };
  return box;
}

describe("hf-import parser (no network)", () => {
  it("parses a Hugging Face API model payload into kind-2003-ready metadata", () => {
    const body = {
      modelId: "meta-llama/Llama-3-70B",
      tags: ["transformers", "license:apache-2.0", "llama"],
      config: { architectures: ["LlamaForCausalLM"], model_type: "llama" },
      safetensors: { parameters: { total: 70_552_670_208 } },
      siblings: [
        { rfilename: "config.json", size: 819, blobId: "a" },
        { rfilename: "model-00001-of-00002.safetensors", size: 123456789, blobId: "b" },
        { rfilename: "tokenizer.json" }, // size omitted by the API
      ],
    };
    const imp = parseHfModelApi(body);
    expect(imp.modelId).toBe("meta-llama/Llama-3-70B");
    expect(imp.license).toBe("apache-2.0");
    expect(imp.architecture).toBe("llamaforcausalLM".toLowerCase());
    expect(imp.params).toBe("70.55B");
    expect(imp.files).toHaveLength(3);
    expect(imp.files[1].size).toBe(123456789);
    expect(imp.files[2].size).toBe(null); // unknown sizes stay null
    expect(imp.totalSize).toBe(123457608);
    expect(imp.source).toBe("huggingface.co");
  });

  it("falls back to bare-tag license detection and config.model_type", () => {
    expect(detectLicense(["mit", "transformers"])).toBe("mit");
    expect(detectLicense(["license:bsd-3-clause"])).toBe("bsd-3-clause");
    expect(detectLicense([])).toBe(undefined);
    const imp = parseHfModelApi({
      id: "org/small-model",
      tags: ["cc-by-4.0"],
      config: { model_type: "gpt2" },
    });
    expect(imp.license).toBe("cc-by-4.0");
    expect(imp.architecture).toBe("gpt2");
    expect(imp.params).toBe(undefined);
  });

  it("formats parameter counts and rejects empty payloads", () => {
    expect(formatParams(8_000_000_000)).toBe("8B");
    expect(formatParams(7_000_000)).toBe("7M");
    expect(formatParams(0)).toBe(undefined);
    expect(() => parseHfModelApi({})).toThrow(/model id/);
    expect(() => parseHfModelApi(null)).toThrow();
  });
});

describe("torznab", () => {
  async function publishedModelEvent(relay: TestRelay, title: string) {
    const dir = await makeFixtureDir("torznab-");
    await writeModelDir(dir);
    const secret = generateSecretKey();
    const event = createModelEvent(
      {
        title,
        modelId: "openweights/demo-model",
        infoHashHex: "de9c880462e01928a6e70e21fd9e42ad5c1db58a",
        license: "apache-2.0",
        architecture: "llama",
        quantization: "Q4_K_M",
        params: "8B",
        files: [
          { name: "model.gguf", size: 262144 },
          { name: "config.json", size: 45 },
        ],
        webSeeds: ["http://127.0.0.1:8099/"],
      },
      secret,
    );
    await fetchrelay(relay.url, event);
    return { event, dir };
  }

  async function fetchrelay(url: string, event: unknown): Promise<void> {
    const { default: WebSocket } = await import("ws");
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.on("open", () => ws.send(JSON.stringify(["EVENT", event])));
      ws.on("message", () => {
        ws.close();
        resolve();
      });
      ws.on("error", reject);
    });
  }

  it("maps a kind-2003 event to a Torznab item with magnet, size and attrs", () => {
    const secret = generateSecretKey();
    const event = createModelEvent(
      {
        title: "Demo & Model",
        modelId: "openweights/demo-model",
        infoHashHex: "de9c880462e01928a6e70e21fd9e42ad5c1db58a",
        license: "apache-2.0",
        files: [
          { name: "model.gguf", size: 262144, sha256: "ab".repeat(32) },
          { name: "config.json", size: 45 },
        ],
        createdAt: 1797012739,
      },
      secret,
    );
    const item = eventToTorznabItem(parseModelEvent(event)!);
    expect(item.title).toBe("Demo & Model");
    expect(item.size).toBe(262144 + 45);
    expect(item.magnet).toContain("btih:de9c880462e01928a6e70e21fd9e42ad5c1db58a");
    expect(item.magnet).toContain("dn=openweights");
    expect(item.license).toBe("apache-2.0");
    expect(item.sha256).toBe("ab".repeat(32));
    expect(new Date(item.pubdate).getTime()).toBe(1797012739 * 1000);

    const xml = buildSearchXml([item]);
    expect(xml).toContain("<title>Demo &amp; Model</title>"); // escaped
    expect(xml).toContain(`<attr name="infohash">${item.infoHash}</attr>`);
    expect(xml).toContain(`<size>${item.size}</size>`);
    expect(xml).toContain(`xbtid="${TORZNAB_CATEGORY}"`);

    const caps = buildCapsXml();
    expect(caps).toContain("<search available=\"yes\" supportedParams=\"q\" />");
    expect(caps).toContain("<tv-search available=\"yes\" supportedParams=\"q\" />");
  });

  it("filters items by whitespace tokens on title/modelId", () => {
    const items = [
      { title: "Qwen 72B", modelId: "openweights/qwen", magnet: "m1", infoHash: "h1", size: 1, pubdate: "", categories: [] },
      { title: "Llama", modelId: "meta/llama", magnet: "m2", infoHash: "h2", size: 2, pubdate: "", categories: [] },
    ];
    expect(filterItems(items, "qwen 72")).toHaveLength(1);
    expect(filterItems(items, "llama")).toHaveLength(1);
    expect(filterItems(items, "")).toHaveLength(2);
    expect(filterItems(items, "zzz")).toHaveLength(0);
  });

  it("serves caps/search/tvsearch over HTTP against a real local relay (XML + JSON)", async () => {
    const relay = await startTestRelay();
    cleanups.push(relay.close);
    await publishedModelEvent(relay, "Demo & Model");

    const xmlSrv = await runTorznabServer({
      port: 0,
      relays: [relay.url],
      cacheTtlMs: 0,
    });
    cleanups.push(xmlSrv.close);
    const jsonSrv = await runTorznabServer({
      port: 0,
      relays: [relay.url],
      json: true,
      cacheTtlMs: 0,
    });
    cleanups.push(jsonSrv.close);

    const caps = await (await fetch(xmlSrv.url + "?t=caps")).text();
    expect(caps).toContain("<caps>");

    const search = await (await fetch(xmlSrv.url + "?t=search&q=demo")).text();
    expect(search).toContain("<rss");
    expect(search).toContain("Demo &amp; Model");
    expect(search).toContain("btih:de9c880462e01928a6e70e21fd9e42ad5c1db58a");

    const miss = await (await fetch(xmlSrv.url + "?t=tvsearch&q=nonexistent")).text();
    expect(miss).toContain("<rss");
    expect(miss).not.toContain("Demo");

    const json = await (await fetch(jsonSrv.url + "?t=search&q=")).json();
    expect(json.ok).toBe(true);
    expect(json.results[0].infoHash).toBe("de9c880462e01928a6e70e21fd9e42ad5c1db58a");
    expect(json.results[0].size).toBe(262144 + 45);
  });
});

describe("social commands (comment / seed-status / report)", () => {
  async function setup(): Promise<{ relay: TestRelay; secret: Uint8Array }> {
    const relay = await startTestRelay();
    cleanups.push(relay.close);
    const secret = generateSecretKey();
    const event = createModelEvent(
      {
        title: "Social Model",
        modelId: "openweights/social",
        infoHashHex: "de9c880462e01928a6e70e21fd9e42ad5c1db58a",
        files: [{ name: "model.gguf", size: 262144 }],
      },
      secret,
    );
    const { default: WebSocket } = await import("ws");
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(relay.url);
      ws.on("open", () => ws.send(JSON.stringify(["EVENT", event])));
      ws.on("message", () => { ws.close(); resolve(); });
      ws.on("error", reject);
    });
    return { relay, secret };
  }

  it("publishes a kind-2004 comment referencing the model event", async () => {
    const { relay, secret } = await setup();
    const hex = Buffer.from(secret).toString("hex");
    const box = capture();
    const code = await runComment(
      { modelId: "openweights/social", relays: [relay.url], nsec: hex, content: "nice model" },
      box.write,
    );
    expect(code).toBe(0);
    const out = JSON.parse(box.out);
    expect(out.kind).toBe(2004);
    expect(out.event.tags.find((t: string[]) => t[0] === "e")[1]).toBe(out.modelEventId);
    expect(relay.store.some((e) => e.kind === 2004 && e.content === "nice model")).toBe(true);
  });

  it("publishes a kind-2005 seeding status with the infohash x-tag", async () => {
    const { relay, secret } = await setup();
    const hex = Buffer.from(secret).toString("hex");
    const box = capture();
    const code = await runSeedStatus(
      { modelId: "openweights/social", relays: [relay.url], nsec: hex },
      box.write,
    );
    expect(code).toBe(0);
    const out = JSON.parse(box.out);
    expect(out.kind).toBe(2005);
    expect(out.event.tags.find((t: string[]) => t[0] === "x")[1]).toBe(out.infoHash);
    expect(out.event.content).toBe("seeding");
  });

  it("rejects an unknown report type and accepts a valid one", async () => {
    const { relay, secret } = await setup();
    const hex = Buffer.from(secret).toString("hex");
    await expect(
      runReport({ modelId: "openweights/social", relays: [relay.url], nsec: hex, type: "vibes" }),
    ).rejects.toThrow(/--type must be one of/);
    const box = capture();
    const code = await runReport(
      { modelId: "openweights/social", relays: [relay.url], nsec: hex, type: "spam" },
      box.write,
    );
    expect(code).toBe(0);
    const out = JSON.parse(box.out);
    expect(out.kind).toBe(1984);
    expect(out.event.tags.find((t: string[]) => t[0] === "l")[1]).toBe("spam");
  });
});