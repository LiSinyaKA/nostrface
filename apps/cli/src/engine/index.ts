/**
 * Engine loader. The webtorrent implementation (and its native addons:
 * node-datachannel, utp-native) is imported lazily so a load failure
 * degrades to the web-seed-only download path instead of crashing `ow`.
 *
 * `OW_ENGINE=none` disables the engine entirely.
 */

import type { EngineOptions, TorrentEngine } from "./types.js";

export type { TorrentEngine, EngineOptions } from "./types.js";
export * from "./types.js";

export type EngineFactory = (opts: EngineOptions) => Promise<TorrentEngine>;

export interface LoadedEngine {
  engine: TorrentEngine | null;
  /** why the engine is unavailable */
  error?: string;
}

export const webtorrentFactory: EngineFactory = async (opts) => {
  const mod = await import("./webtorrent.js");
  return mod.createWebTorrentEngine(opts);
};

export async function loadEngine(
  opts: EngineOptions = {},
  factory: EngineFactory = webtorrentFactory,
): Promise<LoadedEngine> {
  const env = (process.env.NF_ENGINE ?? process.env.OW_ENGINE ?? "").toLowerCase();
  if (env === "none") {
    return { engine: null, error: "disabled by NF_ENGINE=none (or OW_ENGINE=none)" };
  }
  try {
    return { engine: await factory(opts) };
  } catch (err) {
    return { engine: null, error: err instanceof Error ? err.message : String(err) };
  }
}
