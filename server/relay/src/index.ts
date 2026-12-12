#!/usr/bin/env node
/**
 * OpenWeights relay — minimal, self-hostable Nostr relay (PRD §4 "Relays",
 * §5.5 indexer, §9 self-hosting docs).
 *
 * NIP-01 messages: EVENT / REQ / EVENT / EOSE / OK / CLOSE, plus NIP-09
 * deletion (kind 5) propagation. Strict signature verification on ingest
 * (PRD §6): events with a bad signature are rejected with OK false.
 *
 * Filter support: ids, kinds, #e/#x/#d/#p (any single-letter tag), author,
 * since/until, limit — multiple filters per REQ.
 *
 * Self-hosting (see README.md):
 *   node server/relay/dist/index.js --port=7777 [--host=0.0.0.0]
 *       [--data=/var/lib/ow-relay/events.json]
 *
 *   --data <path>  JSON file holding the stored events; loaded at startup
 *                  and rewritten (atomically) after every accepted event, so
 *                  the relay survives restarts. All event kinds persist.
 *
 *   --scrape-interval=15m  periodically scrape the trackers of every stored
 *                  kind-2003 model (newest per id) and publish signed kind-2005
 *                  `tracker-scrape` health events to this relay itself.
 *                  Requires --scrape-nsec=nsec1... (or OW_SCRAPE_NSEC env).
 *
 * Exposed both as a library (startRelay) for e2e tests and as the `ow-relay`
 * bin.
 */

import { WebSocketServer, type WebSocket } from "ws";
import { verifyEvent, type Event } from "nostr-tools";
import { fileURLToPath } from "node:url";
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

import { nip19 } from "nostr-tools";
import { DEFAULT_TRACKERS, parseModelEvent, type ParsedModelEvent } from "@nostrface/core/node";

import {
  healthEventsFromReports,
  latestPerModel,
  parseDuration,
  scrapeModels,
  type ModelScrapeReport,
} from "./scrape.js";

const MAX_STORED = 10_000;
/** Reject oversized frames (ws default is ~100 MB). */
const MAX_PAYLOAD_BYTES = 1024 * 1024;
const DELETION_KIND = 5;

function matchesFilter(event: Event, filter: Record<string, any>): boolean {
  if (filter.ids && !filter.ids.includes(event.id)) return false;
  if (filter.kinds && !filter.kinds.includes(event.kind)) return false;
  if (filter.author && event.pubkey !== filter.author) return false;
  if (filter.since && event.created_at < filter.since) return false;
  if (filter.until && event.created_at > filter.until) return false;
  for (const [key, values] of Object.entries(filter)) {
    if (!key.startsWith("#")) continue;
    const tagName = key.slice(1);
    const tagValues = event.tags
      .filter((t) => t[0] === tagName)
      .map((t) => t[1]);
    if (!tagValues.some((v) => (values as string[]).includes(v))) return false;
  }
  return true;
}

/** Apply NIP-09 deletion: remove events addressed by a kind-5 event. */
function applyDeletion(store: Event[], del: Event): Event[] {
  const eIds = new Set(del.tags.filter((t) => t[0] === "e").map((t) => t[1]));
  const dTags = new Set(del.tags.filter((t) => t[0] === "d").map((t) => t[1]));
  const aTags = del.tags.filter((t) => t[0] === "a").map((t) => t[1]); // kind:pubkey:dtag
  return store.filter((ev) => {
    if (eIds.has(ev.id)) return false;
    if (dTags.size > 0 && ev.kind >= 30000 && ev.kind < 40000) {
      const d = ev.tags.find((t) => t[0] === "d")?.[1];
      if (d && dTags.has(d)) return false;
    }
    for (const a of aTags) {
      const parts = a.split(":");
      if (parts.length === 3 && ev.kind === Number(parts[0]) && ev.pubkey === parts[1]) {
        const d = ev.tags.find((t) => t[0] === "d")?.[1];
        if (d === parts[2]) return false;
      }
    }
    return true;
  });
}

export interface RelayScrapeOptions {
  /** run a scrape cycle every N ms (0/undefined = only via scrapeNow()) */
  intervalMs?: number;
  /** signing key for the kind-2005 health events */
  secretKey: Uint8Array;
  /** extra trackers scraped for every model */
  trackers?: string[];
  /** trackers used for models that publish none (default: core DEFAULT_TRACKERS) */
  fallbackTrackers?: readonly string[];
  /** per-tracker timeout */
  timeoutMs?: number;
  /** delay before the first scheduled cycle (default 5000 ms) */
  initialDelayMs?: number;
  /** called after every cycle (logging) */
  onCycle?: (r: ScrapeCycleResult) => void;
}

export interface ScrapeCycleResult {
  models: number;
  published: number;
  reports: ModelScrapeReport[];
  error?: string;
}

export interface RelayOptions {
  /** JSON file for durable storage of all accepted events */
  dataPath?: string;
  /** in-process tracker scraper publishing kind-2005 events to this relay */
  scrape?: RelayScrapeOptions;
}

export interface RelayHandle {
  port: number;
  url: string;
  eventCount(): number;
  /** run one scrape cycle now (requires options.scrape) */
  scrapeNow(): Promise<ScrapeCycleResult>;
  close(): Promise<void>;
}

export async function startRelay(
  port = 0,
  host = "127.0.0.1",
  options: RelayOptions = {},
): Promise<RelayHandle> {
  let stored: Event[] = [];
  // load persisted events at startup
  if (options.dataPath && existsSync(options.dataPath)) {
    try {
      const raw = JSON.parse(readFileSync(options.dataPath, "utf8"));
      if (Array.isArray(raw)) {
        stored = raw.filter(
          (e) =>
            e && typeof e.id === "string" && typeof e.kind === "number" && verifyEvent(e),
        );
      }
    } catch {
      // corrupt file: start empty rather than crash
      stored = [];
    }
  }

  const persist = (): void => {
    if (!options.dataPath) return;
    try {
      mkdirSync(path.dirname(options.dataPath), { recursive: true });
      const tmp = options.dataPath + ".tmp";
      writeFileSync(tmp, JSON.stringify(stored, null, 2));
      renameSync(tmp, options.dataPath); // atomic replace
    } catch {
      // persistence is best-effort; never kill the relay on IO errors
    }
  };
  persist(); // re-persist the loaded set (normalizes the file)

  const wss = new WebSocketServer({ port, host, maxPayload: MAX_PAYLOAD_BYTES });
  // connection -> subId -> filters
  const subs = new Map<WebSocket, Map<string, Record<string, any>[]>>();

  const sendToSubscribers = (event: Event): void => {
    for (const [ws, connSubs] of subs) {
      for (const filters of connSubs.values()) {
        if (filters.some((f) => matchesFilter(event, f))) {
          ws.send(JSON.stringify(["EVENT", "push", event]));
        }
      }
    }
  };

  /** Verify, store, persist and fan out one event. */
  const ingest = (event: Event): boolean => {
    if (!verifyEvent(event)) return false;
    if (event.kind === DELETION_KIND) {
      stored = applyDeletion(stored, event);
    }
    // deletion events are kept too so other relays can learn about them
    // (NIP-09), bounded like everything else
    stored.push(event);
    if (stored.length > MAX_STORED) stored.splice(0, stored.length - MAX_STORED);
    persist();
    sendToSubscribers(event);
    return true;
  };

  // ---- in-process tracker scraper (--scrape-interval) ----
  let scrapeRunning: Promise<ScrapeCycleResult> | null = null;
  const runScrape = async (): Promise<ScrapeCycleResult> => {
    const sc = options.scrape;
    if (!sc) throw new Error("relay: scraping not configured");
    const models = latestPerModel(
      stored
        .filter((e) => e.kind === 2003)
        .map((e) => parseModelEvent(e))
        .filter((p): p is ParsedModelEvent => p !== null),
    );
    try {
      const reports = await scrapeModels(models, {
        extraTrackers: sc.trackers,
        fallbackTrackers: sc.fallbackTrackers ?? DEFAULT_TRACKERS,
        timeoutMs: sc.timeoutMs,
      });
      let published = 0;
      for (const ev of healthEventsFromReports(reports, sc.secretKey)) {
        if (ingest(ev)) published++;
      }
      return { models: models.length, published, reports };
    } catch (err) {
      return {
        models: models.length,
        published: 0,
        reports: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };
  const scrapeNow = (): Promise<ScrapeCycleResult> => {
    // never overlap cycles: callers share the in-flight one
    if (!scrapeRunning) {
      scrapeRunning = runScrape().finally(() => {
        scrapeRunning = null;
      });
    }
    return scrapeRunning;
  };
  const scrapeTimers: NodeJS.Timeout[] = [];
  if (options.scrape?.intervalMs && options.scrape.intervalMs > 0) {
    const sc = options.scrape;
    const cycle = (): void => {
      void scrapeNow().then((r) => sc.onCycle?.(r));
    };
    const first = setTimeout(cycle, sc.initialDelayMs ?? 5000);
    const every = setInterval(cycle, sc.intervalMs);
    first.unref();
    every.unref();
    scrapeTimers.push(first, every);
  }

  wss.on("connection", (ws) => {
    subs.set(ws, new Map());
    ws.on("message", (data) => {
      let msg: unknown;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (!Array.isArray(msg)) return;
      const [type, ...rest] = msg as [string, ...unknown[]];

      if (type === "EVENT" && rest[0] && typeof rest[0] === "object") {
        const event = rest[0] as Event;
        if (ingest(event)) {
          ws.send(JSON.stringify(["OK", event.id, true, ""]));
        } else {
          ws.send(JSON.stringify(["OK", event.id ?? "", false, "invalid: bad signature"]));
        }
      } else if (type === "REQ" && typeof rest[0] === "string" && rest.length >= 2) {
        const [subId, ...filters] = rest as [string, ...Record<string, any>[]];
        subs.get(ws)?.set(subId, filters);
        for (const filter of filters) {
          const limit = typeof filter.limit === "number" && filter.limit > 0 ? filter.limit : undefined;
          // newest-first so `limit` returns the most recent N events
          const ordered = [...stored].sort((a, b) => b.created_at - a.created_at);
          let sent = 0;
          for (const event of ordered) {
            if (limit !== undefined && sent >= limit) break;
            if (matchesFilter(event, filter)) {
              ws.send(JSON.stringify(["EVENT", subId, event]));
              sent++;
            }
          }
        }
        ws.send(JSON.stringify(["EOSE", subId]));
      } else if (type === "CLOSE" && typeof rest[0] === "string") {
        subs.get(ws)?.delete(rest[0]);
      }
    });
    ws.on("close", () => subs.delete(ws));
  });

  await new Promise<void>((resolve, reject) => {
    wss.once("listening", resolve);
    wss.once("error", reject);
  });

  const actualPort = (wss.address() as any).port as number;
  return {
    port: actualPort,
    url: `ws://${host}:${actualPort}`,
    eventCount: () => stored.length,
    scrapeNow,
    close: () =>
      new Promise<void>((resolve) => {
        for (const t of scrapeTimers) clearTimeout(t);
        for (const ws of subs.keys()) {
          try {
            ws.close();
          } catch {
            /* ignore */
          }
        }
        wss.close(() => resolve());
      }),
  };
}

const USAGE = [
  "NostrFace relay — minimal self-hostable Nostr relay (NIP-01 + NIP-09 deletion)",
  "",
  "usage: nf-relay [--port=N] [--host=ADDR] [--data=EVENTS.json]",
  "                [--scrape-interval=15m --scrape-nsec=nsec1... [--scrape-tracker=URL]...]",
  "",
  "  --port=N         TCP port to listen on (default 7284)",
  "  --host=ADDR       bind address (default 0.0.0.0)",
  "  --data=EVENTS.json  persist all accepted event kinds to this JSON file;",
  "                    the file is loaded at startup and rewritten atomically",
  "                    after each accepted event (survives restarts)",
  "  --scrape-interval=D  scrape the trackers of every stored kind-2003 model",
  "                    (newest per id) every D (e.g. 15m, 1h) and publish signed",
  "                    kind-2005 tracker-scrape health events to this relay",
  "  --scrape-nsec=KEY  signing key for health events (or NF_SCRAPE_NSEC env)",
  "  --scrape-tracker=URL  extra tracker scraped for every model (repeatable)",
  "  --scrape-timeout=D  per-tracker timeout (default 8s)",
  "",
  "Strict signature verification: events with invalid signatures are",
  "rejected with OK false. Filters support ids/kinds/#e/#x/#d/#p/author/",
  "since/until/limit with multiple filters per REQ.",
  "",
  "Self-hosting: run it next to any Node 20+ host, point ow/web at",
  "ws://your-host:PORT, and keep the --data file for durability.",
].join("\n");

// bin entrypoint (resolve symlinks so ~/.local/bin/nf-relay works)
let resolvedArgv1: string | null = null;
if (process.argv[1]) {
  try {
    resolvedArgv1 = realpathSync(process.argv[1]);
  } catch {
    resolvedArgv1 = process.argv[1];
  }
}
if (resolvedArgv1 && fileURLToPath(import.meta.url) === resolvedArgv1) {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    process.exit(0);
  }
  const get = (name: string): string | undefined => {
    const hit = argv.find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : undefined;
  };
  const getAll = (name: string): string[] =>
    argv.filter((a) => a.startsWith(`--${name}=`)).map((a) => a.slice(name.length + 3));
  const port = Number(get("port") ?? 7284);
  const host = get("host") ?? "0.0.0.0";
  const dataPath = get("data");
  let scrape: RelayScrapeOptions | undefined;
  try {
    const interval = get("scrape-interval");
    if (interval) {
      const intervalMs = parseDuration(interval);
      if (intervalMs < 60_000) throw new Error("--scrape-interval must be >= 1m (be polite to trackers)");
      const nsec = get("scrape-nsec") ?? process.env.NF_SCRAPE_NSEC ?? process.env.OW_SCRAPE_NSEC;
      if (!nsec) throw new Error("--scrape-interval requires --scrape-nsec=nsec1... or NF_SCRAPE_NSEC");
      const timeout = get("scrape-timeout");
      scrape = {
        intervalMs,
        secretKey: decodeKey(nsec),
        trackers: getAll("scrape-tracker"),
        timeoutMs: timeout ? parseDuration(timeout) : undefined,
        onCycle: (r) =>
          console.log(
            `nf-relay scrape: ${r.models} models, ${r.published} health events published` +
              (r.error ? ` (error: ${r.error})` : ""),
          ),
      };
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
  startRelay(port, host, { dataPath, scrape }).then((h) => {
    console.log(
      `nf-relay listening on ws://${host}:${h.port}` +
        (dataPath ? ` (persisting to ${dataPath})` : "") +
        (scrape ? ` (scraping every ${get("scrape-interval")})` : ""),
    );
  });
}

function decodeKey(s: string): Uint8Array {
  const v = s.trim();
  if (v.startsWith("nsec1")) {
    const d = nip19.decode(v);
    if (d.type !== "nsec") throw new Error("--scrape-nsec: not an nsec");
    return d.data as Uint8Array;
  }
  if (/^[0-9a-f]{64}$/i.test(v)) return Uint8Array.from(Buffer.from(v, "hex"));
  throw new Error("--scrape-nsec: expected nsec1... or 64-hex");
}
