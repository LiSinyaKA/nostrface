/**
 * P2P slice phase 3: webtorrent engine.
 *
 *  - in-process swarm through a local bittorrent-tracker (DHT off, LSD off,
 *    magnet-only, NO web seeds): `ow seed` (A) → `ow download --seed` (B) →
 *    C downloads from B alone after A stops; hybrid v1/v2 torrent with
 *    BEP-47 pads, which never reach the output dir
 *  - tamper: peers deliver bytes that piece-verify but contradict the
 *    event's sha256 tags → fail
 *  - fallbacks: engine fails to load → web seeds (warning); engine loads but
 *    no peers → metadata timeout → web seeds
 *  - ow seed metainfo matching (torrent file, byte-exact name swap, refusal)
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { generateSecretKey, nip19 } from "nostr-tools";
import {
  RelayPool,
  createHybridTorrent,
  createModelEvent,
  parseModelEvent,
  sha256File,
} from "@openweights/core/node";

import { runPublish } from "../src/publish.js";
import { runDownload } from "../src/download.js";
import { matchTorrent, nameCandidates, runSeed } from "../src/seed.js";
import { createWebTorrentEngine } from "../src/engine/webtorrent.js";
import { infoHashesOf, withTorrentName } from "../src/engine/torrent-file.js";
import { OwChunkStore, mapTorrentFiles } from "../src/engine/store.js";
import { makeFixtureDir, startStaticServer, startTestRelay, writeModelDir } from "./helpers.js";
import { startLocalTracker } from "./tracker-helpers.js";

const cleanups: (() => Promise<void> | void)[] = [];
beforeEach(() => {
  vi.stubEnv("OW_ENGINE", "webtorrent");
});
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
  vi.unstubAllEnvs();
});

const NO_DHT = { dht: false, lsd: false, nat: false };

function chunks() {
  const out: string[] = [];
  return { out, write: (s: string) => void out.push(s) };
}

/** Write callback that resolves once a chunk satisfies `pred`. */
function waitForWrite(pred: (s: string) => boolean) {
  const out: string[] = [];
  let resolve!: (s: string) => void;
  const hit = new Promise<string>((r) => (resolve = r));
  return {
    out,
    hit,
    write: (s: string) => {
      out.push(s);
      if (pred(s)) resolve(s);
    },
  };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

async function listTree(dir: string): Promise<string[]> {
  const out: string[] = [];
  async function walk(abs: string, rel: string): Promise<void> {
    for (const e of await readdir(abs, { withFileTypes: true })) {
      const r = rel ? rel + "/" + e.name : e.name;
      if (e.isDirectory()) await walk(path.join(abs, e.name), r);
      else out.push(r);
    }
  }
  await walk(dir, "");
  return out.sort();
}

async function publishModel(opts: {
  relayUrl: string;
  dir: string;
  modelId: string;
  trackers: string[];
  webSeeds?: string[];
  outDir?: string;
}) {
  const box = chunks();
  const code = await runPublish(
    {
      dir: opts.dir,
      modelId: opts.modelId,
      relays: [opts.relayUrl],
      nsec: nip19.nsecEncode(generateSecretKey()),
      webSeeds: opts.webSeeds ?? [],
      trackers: opts.trackers,
      pieceLength: 16384,
      outDir: opts.outDir,
    },
    box.write,
  );
  expect(code).toBe(0);
  return JSON.parse(box.out.join(""));
}

describe("OwChunkStore + metainfo helpers", () => {
  it("maps multi-file paths under dir, treats .pad files as virtual zeros", async () => {
    const dir = await makeFixtureDir("store");
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    const files = [
      { path: "m/a.bin", length: 10, offset: 0 },
      { path: "m/.pad/6", length: 6, offset: 10 },
      { path: "m/sub/b.bin", length: 16, offset: 16 },
    ];
    const mapped = mapTorrentFiles(dir, "m", files);
    expect(mapped.map((f) => f.rel)).toEqual(["a.bin", ".pad/6", "sub/b.bin"]);
    expect(mapped[1].dest).toBeNull();
    expect(() => mapTorrentFiles(dir, "m", [{ path: "m/../../evil", length: 1, offset: 0 }])).toThrow(/unsafe/);

    const store = new OwChunkStore(16, { dir, name: "m", files, length: 32 });
    const piece0 = Buffer.concat([Buffer.alloc(10, 7), Buffer.alloc(6, 9)]); // pad bytes are discarded
    await new Promise<void>((res, rej) => store.put(0, piece0, (e) => (e ? rej(e) : res())));
    await new Promise<void>((res, rej) => store.put(1, Buffer.alloc(16, 5), (e) => (e ? rej(e) : res())));
    const got = await new Promise<Uint8Array>((res, rej) =>
      store.get(0, null, (e, b) => (e ? rej(e) : res(b!))),
    );
    expect(Buffer.from(got)).toEqual(Buffer.concat([Buffer.alloc(10, 7), Buffer.alloc(6, 0)]));
    expect(await listTree(dir)).toEqual(["a.bin", "sub/b.bin"]);
    await new Promise<void>((res) => store.close(() => res()));
  });

  it("withTorrentName swaps info.name byte-exactly (matches a fresh build)", async () => {
    const dir = await makeFixtureDir("rename");
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    await writeModelDir(dir);
    const files = ["config.json", "model.gguf", "sub/notes.txt"].map((p) => ({ path: p, source: path.join(dir, p) }));
    const a = await createHybridTorrent({ name: "alpha", pieceLength: 16384, files });
    const b = await createHybridTorrent({ name: "beta-model", pieceLength: 16384, files });
    const swapped = withTorrentName(a.torrent, "beta-model");
    expect(infoHashesOf(swapped)).toEqual({ v1: b.infoHashV1, v2: b.infoHashV2 });
    expect(infoHashesOf(a.torrent).v1).toBe(a.infoHashV1);
  });
});

describe("ow seed metainfo matching", () => {
  it("uses a matching .torrent, rebuilds by name candidates, refuses tampered data", async () => {
    const root = await makeFixtureDir("match");
    cleanups.push(() => rm(root, { recursive: true, force: true }));
    const src = path.join(root, "tiny-model");
    await mkdir(src);
    await writeModelDir(src);
    const relay = await startTestRelay();
    cleanups.push(relay.close);
    const pub = await publishModel({ relayUrl: relay.url, dir: src, modelId: "acme/tiny-model", trackers: [] });
    const p = parseModelEvent(pub.event)!;

    // 1. the .torrent ow publish wrote into the dir
    const m1 = await matchTorrent(src, p);
    expect(m1.match?.matchedBy).toBe("torrent-file");

    // 2. copy without .torrent into a differently named dir → model-id tail
    const copy = path.join(root, "elsewhere");
    await cp(src, copy, { recursive: true });
    await rm(path.join(copy, "tiny-model.torrent"));
    expect(nameCandidates(copy, p)).toContain("tiny-model");
    const m2 = await matchTorrent(copy, p);
    expect(m2.match?.matchedBy).toBe("rebuild");
    expect(m2.match?.name).toBe("tiny-model");
    expect(infoHashesOf(m2.match!.torrent).v1).toBe(pub.infoHash);

    // wrong explicit name → no match, with a trace of what was tried
    const m3 = await matchTorrent(copy, p, { name: "nope" });
    expect(m3.match).toBeNull();
    expect(m3.tried.some((t) => t.includes('name="nope"'))).toBe(true);

    // 3. tampered file → refuse
    const cfg = await readFile(path.join(copy, "config.json"));
    cfg[3] ^= 0x01; // same size, different bytes
    await writeFile(path.join(copy, "config.json"), cfg);
    await expect(matchTorrent(copy, p)).rejects.toThrow(/differ from the event's sha256/);
  });
});

describe("webtorrent engine swarm (local tracker, DHT off, magnet-only)", () => {
  it("A seeds (ow seed) → B downloads + --seed → C downloads from B only", async () => {
    const tracker = await startLocalTracker();
    cleanups.push(tracker.close);
    const relay = await startTestRelay();
    cleanups.push(relay.close);

    const root = await makeFixtureDir("swarm");
    cleanups.push(() => rm(root, { recursive: true, force: true }));
    const src = path.join(root, "swarm-model");
    await mkdir(src);
    const names = await writeModelDir(src);
    // .torrent goes elsewhere so `ow seed` must rebuild it from the files
    const meta = path.join(root, "meta");
    await mkdir(meta);
    const pub = await publishModel({
      relayUrl: relay.url,
      dir: src,
      modelId: "acme/swarm-model",
      trackers: [tracker.http, tracker.udp],
      outDir: meta,
    });
    const ev = parseModelEvent(pub.event)!;
    expect(ev.webSeedEntries).toEqual([]); // magnet-only: peers or nothing
    expect(ev.infoHashV2).toMatch(/^[0-9a-f]{64}$/); // hybrid

    // A: ow seed <src> --id acme/swarm-model
    const stopA = deferred();
    const aOut = waitForWrite((s) => s.includes('"seeding": true') || s.includes('"ok": false'));
    const aDone = runSeed(
      {
        dir: src,
        modelId: "acme/swarm-model",
        relays: [relay.url],
        policy: {},
        engineOptions: NO_DHT,
        seedStop: stopA.promise,
      },
      aOut.write,
    );
    const aStart = JSON.parse(await aOut.hit);
    expect(aStart.ok).toBe(true);
    expect(aStart.matchedBy).toBe("rebuild");
    expect(aStart.infoHash).toBe(pub.infoHash);
    expect(aStart.transports).not.toContain("dht");

    // B: ow download --seed (peers only)
    const bDir = path.join(root, "b");
    const stopB = deferred();
    const bOut = waitForWrite((s) => s.includes('"results"'));
    const bDone = runDownload(
      {
        modelId: "acme/swarm-model",
        dir: bDir,
        relays: [relay.url],
        engineOptions: NO_DHT,
        peerTimeoutMs: 20_000,
        seed: {},
        seedStop: stopB.promise,
      },
      bOut.write,
    );
    const bRes = JSON.parse(await bOut.hit);
    expect(bRes.ok).toBe(true);
    expect(bRes.p2p.used).toBe(true);
    expect(bRes.p2p.complete).toBe(true);
    expect(bRes.seeding).toBe(true);
    expect(bRes.results).toHaveLength(3);
    for (const r of bRes.results) {
      expect(r.status).toBe("verified");
      expect(r.source).toBe("p2p");
    }
    // pad files never hit the disk; layout = event file names
    expect(await listTree(bDir)).toEqual([...names].map((n) => n.split(path.sep).join("/")).sort());
    for (const f of pub.files as { name: string; sha256: string }[]) {
      expect(await sha256File(path.join(bDir, f.name))).toBe(f.sha256);
    }

    // stop A; C can only get the data from B
    stopA.resolve();
    expect(await aDone).toBe(0);
    const cDir = path.join(root, "c");
    const cOut = chunks();
    const cCode = await runDownload(
      { modelId: "acme/swarm-model", dir: cDir, relays: [relay.url], engineOptions: NO_DHT, peerTimeoutMs: 20_000 },
      cOut.write,
    );
    const cRes = JSON.parse(cOut.out.join(""));
    expect(cCode).toBe(0);
    expect(cRes.results.every((r: { source: string }) => r.source === "p2p")).toBe(true);

    stopB.resolve();
    expect(await bDone).toBe(0);
    const bFinal = JSON.parse(bOut.out[bOut.out.length - 1]);
    expect(bFinal.seeded).toBe(true);
    expect(bFinal.uploaded).toBeGreaterThan(0); // B served C
  }, 60_000);

  it("tamper: piece-valid bytes that contradict the event's sha256 fail the download", async () => {
    const tracker = await startLocalTracker();
    cleanups.push(tracker.close);
    const relay = await startTestRelay();
    cleanups.push(relay.close);
    const root = await makeFixtureDir("tamper");
    cleanups.push(() => rm(root, { recursive: true, force: true }));
    const src = path.join(root, "evil-model");
    await mkdir(src);
    await writeModelDir(src);
    const files = ["config.json", "model.gguf", "sub/notes.txt"];
    const t = await createHybridTorrent({
      name: "evil-model",
      pieceLength: 16384,
      files: files.map((p) => ({ path: p, source: path.join(src, p) })),
      sha256: true,
    });
    // event claims a different sha256 for model.gguf than the torrent carries
    const sk = generateSecretKey();
    const event = createModelEvent(
      {
        title: "evil",
        modelId: "acme/evil-model",
        infoHashHex: t.infoHashV1,
        infoHashV2Hex: t.infoHashV2,
        trackers: [tracker.http],
        files: t.files.map((f) => ({
          name: f.path,
          size: f.length,
          sha256: f.path === "model.gguf" ? "0".repeat(64) : f.sha256!,
        })),
      },
      sk,
    );
    const pool = new RelayPool([relay.url]);
    await pool.connect();
    await pool.publish(event);
    pool.close();

    // seed the real torrent with the bare engine (ow seed would refuse)
    const seeder = createWebTorrentEngine(NO_DHT);
    cleanups.push(() => seeder.destroy());
    const s = await seeder.seed({ torrent: t.torrent, dir: src, announce: [tracker.http] });
    expect(s.complete).toBe(true);

    const out = chunks();
    const code = await runDownload(
      {
        modelId: "acme/evil-model",
        dir: path.join(root, "dl"),
        relays: [relay.url],
        engineOptions: NO_DHT,
        peerTimeoutMs: 20_000,
      },
      out.write,
    );
    const res = JSON.parse(out.out.join(""));
    expect(code).toBe(1);
    expect(res.ok).toBe(false);
    expect(res.p2p.complete).toBe(true); // the engine was happy…
    const gguf = res.results.find((r: { name: string }) => r.name === "model.gguf");
    expect(gguf.status).toBe("tampered"); // …the trust boundary is not
    expect(res.results.filter((r: { status: string }) => r.status === "verified")).toHaveLength(2);
  }, 60_000);
});

describe("download fallbacks", () => {
  async function webSeeded(prefix: string) {
    const tracker = await startLocalTracker();
    cleanups.push(tracker.close);
    const relay = await startTestRelay();
    cleanups.push(relay.close);
    const root = await makeFixtureDir(prefix);
    cleanups.push(() => rm(root, { recursive: true, force: true }));
    const src = path.join(root, "src");
    await mkdir(src);
    await writeModelDir(src);
    const server = await startStaticServer(src);
    cleanups.push(server.close);
    const pub = await publishModel({
      relayUrl: relay.url,
      dir: src,
      modelId: "acme/" + prefix,
      trackers: [tracker.http],
      webSeeds: [server.url],
      outDir: root,
    });
    return { relay, root, pub, modelId: "acme/" + prefix };
  }

  it("engine fails to load → warning + web-seed download", async () => {
    const { relay, root, pub, modelId } = await webSeeded("noengine");
    const out = chunks();
    const code = await runDownload(
      {
        modelId,
        dir: path.join(root, "dl"),
        relays: [relay.url],
        engineFactory: async () => {
          throw new Error("Cannot find module node_datachannel.node");
        },
      },
      out.write,
    );
    const res = JSON.parse(out.out.join(""));
    expect(code).toBe(0);
    expect(res.ok).toBe(true);
    expect(res.p2p.used).toBe(false);
    expect(res.warnings.join(" ")).toMatch(/torrent engine unavailable .*node_datachannel/);
    expect(res.results.every((r: { source: string }) => r.source === "http")).toBe(true);
    for (const f of pub.files as { name: string; sha256: string }[]) {
      expect(await sha256File(path.join(root, "dl", f.name))).toBe(f.sha256);
    }
  });

  it("engine loads but no peers → metadata timeout → web seeds", async () => {
    const { relay, root, modelId } = await webSeeded("nopeers");
    const out = chunks();
    const code = await runDownload(
      { modelId, dir: path.join(root, "dl"), relays: [relay.url], engineOptions: NO_DHT, peerTimeoutMs: 1500 },
      out.write,
    );
    const res = JSON.parse(out.out.join(""));
    expect(code).toBe(0);
    expect(res.p2p).toMatchObject({ used: true, complete: false, reason: "metadata-timeout" });
    expect(res.results.every((r: { status: string; source: string }) => r.status === "verified" && r.source === "http")).toBe(true);
  }, 20_000);

  it("OW_ENGINE=none without web seeds still reports needs_torrent_client", async () => {
    vi.stubEnv("OW_ENGINE", "none");
    const relay = await startTestRelay();
    cleanups.push(relay.close);
    const root = await makeFixtureDir("none");
    cleanups.push(() => rm(root, { recursive: true, force: true }));
    const src = path.join(root, "src");
    await mkdir(src);
    await writeModelDir(src);
    await publishModel({ relayUrl: relay.url, dir: src, modelId: "acme/none", trackers: [], outDir: root });
    const out = chunks();
    expect(await runDownload({ modelId: "acme/none", dir: path.join(root, "dl"), relays: [relay.url] }, out.write)).toBe(0);
    const res = JSON.parse(out.out.join(""));
    expect(res.needs_torrent_client).toBe(true);
    expect(res.warnings.join(" ")).toMatch(/OW_ENGINE=none/);
    void readFile;
  });
});
