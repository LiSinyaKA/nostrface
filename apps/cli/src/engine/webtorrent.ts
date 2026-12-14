/**
 * webtorrent@3 implementation of TorrentEngine.
 *
 * Transports: TCP + uTP (utp-native) + DHT + UDP/HTTP/WS trackers (+ WebRTC
 * peers via node-datachannel, only reachable through wss:// trackers).
 * Hybrid v1/v2 torrents are handled through their v1 view; BEP-47 pad
 * files are virtual (see store.ts). HTTP web seeds are NOT used inside the
 * engine by default: webtorrent's BEP-19 client requests pad files over
 * HTTP (404) and OpenWeights' flat HF seeds don't follow BEP-19 at all, so
 * download.ts serves HTTP seeds itself and re-verifies everything.
 *
 * This module is imported dynamically by ./index.ts so a broken native
 * addon degrades `ow download` to the web-seed path instead of crashing.
 */

import WebTorrent from "webtorrent";

import { scrapeSwarms } from "@nostrface/relay/scrape";

import { owStoreFor, isPadPath } from "./store.js";
import type {
  EngineFile,
  EngineOptions,
  FetchOptions,
  FetchResult,
  Progress,
  ScrapeCountsResult,
  SeedOptions,
  SeedSession,
  TorrentEngine,
} from "./types.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
type WTTorrent = any;
type WTClient = any;

function statsOf(t: WTTorrent): Progress {
  return {
    downloaded: Number(t?.downloaded ?? 0),
    total: Number(t?.length ?? 0),
    progress: Number(t?.progress ?? 0),
    uploaded: Number(t?.uploaded ?? 0),
    peers: Number(t?.numPeers ?? 0),
    downloadSpeed: Number(t?.downloadSpeed ?? 0),
    uploadSpeed: Number(t?.uploadSpeed ?? 0),
  };
}

function fileRelPath(t: WTTorrent, f: { path: string }): string {
  const name: string = t.name;
  const files: { path: string }[] = t.files ?? [];
  const single = files.length === 1 && files[0].path === name;
  const p = f.path.split(/[\\/]/).join("/");
  return single ? p : p.startsWith(name + "/") ? p.slice(name.length + 1) : p;
}

function payloadFiles(t: WTTorrent): EngineFile[] {
  const files: { path: string; length: number }[] = t.files ?? [];
  const single = files.length === 1 && files[0].path === t.name;
  const out: EngineFile[] = [];
  for (const f of files) {
    const rel = fileRelPath(t, f);
    if (!single && isPadPath(rel)) continue;
    out.push({ path: rel, length: f.length });
  }
  return out;
}

function destroyTorrent(t: WTTorrent): Promise<void> {
  return new Promise<void>((resolve) => {
    if (!t || t.destroyed) return resolve();
    try {
      t.destroy({ destroyStore: false }, () => resolve());
    } catch {
      resolve();
    }
  });
}

function sessionFor(t: WTTorrent): SeedSession {
  return {
    infoHash: t.infoHash,
    stats: () => statsOf(t),
    stop: () => destroyTorrent(t),
  };
}

export class WebTorrentEngine implements TorrentEngine {
  readonly name = "webtorrent";
  readonly transports: string[];
  private client: WTClient;

  constructor(opts: EngineOptions = {}) {
    const trackers = opts.trackers !== false;
    this.client = new WebTorrent({
      dht: opts.dht ?? true,
      lsd: opts.lsd ?? false,
      utp: opts.utp ?? true,
      natUpnp: opts.nat ?? false,
      natPmp: opts.nat ?? false,
      tracker: trackers ? {} : false,
      webSeeds: opts.webSeeds ?? false,
      torrentPort: opts.torrentPort ?? 0,
      maxConns: opts.maxConns ?? 55,
      uploadLimit: opts.uploadLimit ?? -1,
      downloadLimit: opts.downloadLimit ?? -1,
    });
    // client-level errors (e.g. listen failures) must not crash the CLI
    this.client.on("error", () => {});
    const t = ["tcp"];
    if (this.client.utp) t.push("utp");
    if (this.client.dht) t.push("dht");
    if (trackers) t.push("trackers");
    if (trackers && WebTorrent.WEBRTC_SUPPORT) t.push("webrtc");
    if (opts.lsd) t.push("lsd");
    if (opts.webSeeds) t.push("webseeds");
    this.transports = t;
  }

  /** Version string of the loaded webtorrent. */
  static get version(): string {
    return String(WebTorrent.VERSION ?? "unknown");
  }

  private add(id: string | Buffer, dir: string, announce?: string[]): WTTorrent {
    return this.client.add(id, {
      path: dir,
      store: owStoreFor(dir),
      storeCacheSlots: 0,
      destroyStoreOnDestroy: false,
      announce: announce && announce.length > 0 ? announce : undefined,
    });
  }

  fetch(opts: FetchOptions): Promise<FetchResult> {
    const metadataTimeoutMs = opts.metadataTimeoutMs ?? 30_000;
    const stallTimeoutMs = opts.stallTimeoutMs ?? 60_000;
    const selectSet = opts.selectFiles && opts.selectFiles.length > 0 ? new Set(opts.selectFiles) : null;
    const t = this.add(opts.torrent ?? opts.magnet, opts.dir, opts.announce);
    if (opts.webSeeds) {
      // only effective when the engine was created with webSeeds: true
      t.once("metadata", () => opts.webSeeds!.forEach((u) => t.addWebSeed(u)));
    }

    let selectedFiles: WTTorrent[] = [];
    const applySelection = () => {
      if (!selectSet || !t.files) return;
      try {
        if (t.pieces?.length > 0) t.deselect(0, t.pieces.length - 1, false);
      } catch {
        /* ignore */
      }
      selectedFiles = [];
      for (const f of t.files) {
        const rel = fileRelPath(t, f);
        if (selectSet.has(rel)) {
          selectedFiles.push(f);
          try {
            f.select();
          } catch {
            /* ignore */
          }
        } else {
          try {
            f.deselect();
          } catch {
            /* ignore */
          }
        }
      }
    };
    const isSelectionDone = (): boolean => {
      if (!selectSet) return Boolean(t.done || t.progress === 1);
      if (selectedFiles.length === 0) return false;
      return selectedFiles.every((f) => Boolean(f.done || (f.length === 0) || f.downloaded >= f.length));
    };

    return new Promise<FetchResult>((resolve) => {
      let settled = false;
      let lastBytes = -1;
      let lastChange = Date.now();
      const startedAt = Date.now();

      const finish = async (
        complete: boolean,
        reason?: FetchResult["reason"],
        error?: string,
      ): Promise<void> => {
        if (settled) return;
        settled = true;
        clearInterval(tick);
        const result: FetchResult = {
          infoHash: t.infoHash,
          name: t.name,
          complete,
          files: t.metadata ? payloadFiles(t) : [],
          torrent: t.torrentFile ? Buffer.from(t.torrentFile) : undefined,
          stats: statsOf(t),
        };
        if (reason) result.reason = reason;
        if (error) result.error = error;
        if (complete && opts.seed) {
          result.session = sessionFor(t);
        } else {
          await destroyTorrent(t);
        }
        resolve(result);
      };

      const tick = setInterval(() => {
        const s = statsOf(t);
        opts.onProgress?.(s);
        if (!t.metadata) {
          if (Date.now() - startedAt > metadataTimeoutMs) void finish(false, "metadata-timeout");
          return;
        }
        if (selectSet && isSelectionDone()) {
          void finish(true);
          return;
        }
        if (s.downloaded !== lastBytes) {
          lastBytes = s.downloaded;
          lastChange = Date.now();
        } else if (Date.now() - lastChange > stallTimeoutMs) {
          void finish(false, "stalled");
        }
      }, 250);

      t.on("error", (err: Error) => void finish(false, "error", err.message));
      t.on("done", () => {
        opts.onProgress?.(statsOf(t));
        void finish(true);
      });
      t.on("metadata", () => {
        lastChange = Date.now();
        applySelection();
      });
      // data already complete on disk: 'done' may not fire after verification
      t.on("ready", () => {
        applySelection();
        if (isSelectionDone()) void finish(true);
      });
    });
  }

  seed(opts: SeedOptions): Promise<SeedSession & { complete: boolean; missingPieces: number }> {
    const t = this.add(opts.torrent, opts.dir, opts.announce);
    return new Promise((resolve, reject) => {
      t.on("error", (err: Error) => reject(err));
      t.on("ready", () => {
        const total: number = t.pieces?.length ?? 0;
        let have = 0;
        for (let i = 0; i < total; i++) if (t.bitfield.get(i)) have++;
        const complete = opts.allowPartial ? have > 0 : total > 0 && have === total;
        if (have < total) {
          // never fetch from peers in `nf seed`: only serve verified pieces we already hold
          try {
            t.deselect(0, total - 1);
          } catch {
            /* older api */
          }
        }
        if (opts.onProgress) t.on("upload", () => opts.onProgress!(statsOf(t)));
        resolve({ ...sessionFor(t), complete, missingPieces: total - have });
      });
    });
  }

  async scrape(infoHash: string, trackers: string[]): Promise<ScrapeCountsResult> {
    const [r] = await scrapeSwarms([{ infoHash, trackers }]);
    return { seeders: r.seeders, leechers: r.leechers, completed: r.completed };
  }

  destroy(): Promise<void> {
    return new Promise<void>((resolve) => {
      try {
        this.client.destroy(() => resolve());
      } catch {
        resolve();
      }
    });
  }
}

export function createWebTorrentEngine(opts: EngineOptions = {}): TorrentEngine {
  return new WebTorrentEngine(opts);
}
