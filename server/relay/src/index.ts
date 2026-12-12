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
 * Exposed both as a library (startRelay) for e2e tests and as the `ow-relay`
 * bin.
 */

import { WebSocketServer, type WebSocket } from "ws";
import { verifyEvent, type Event } from "nostr-tools";
import { fileURLToPath } from "node:url";
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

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

export interface RelayOptions {
  /** JSON file for durable storage of all accepted events */
  dataPath?: string;
}

export interface RelayHandle {
  port: number;
  url: string;
  eventCount(): number;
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
        if (verifyEvent(event)) {
          if (event.kind === DELETION_KIND) {
            stored = applyDeletion(stored, event);
            // keep the deletion event itself in storage so other relays can
            // learn about it (NIP-09), but bounded like everything else
            stored.push(event);
          } else {
            stored.push(event);
          }
          if (stored.length > MAX_STORED) stored.splice(0, stored.length - MAX_STORED);
          persist();
          ws.send(JSON.stringify(["OK", event.id, true, ""]));
          sendToSubscribers(event);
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
    close: () =>
      new Promise<void>((resolve) => {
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
  "OpenWeights relay — minimal self-hostable Nostr relay (NIP-01 + NIP-09 deletion)",
  "",
  "usage: ow-relay [--port=N] [--host=ADDR] [--data=EVENTS.json]",
  "",
  "  --port=N         TCP port to listen on (default 7284)",
  "  --host=ADDR       bind address (default 0.0.0.0)",
  "  --data=EVENTS.json  persist all accepted event kinds to this JSON file;",
  "                    the file is loaded at startup and rewritten atomically",
  "                    after each accepted event (survives restarts)",
  "",
  "Strict signature verification: events with invalid signatures are",
  "rejected with OK false. Filters support ids/kinds/#e/#x/#d/#p/author/",
  "since/until/limit with multiple filters per REQ.",
  "",
  "Self-hosting: run it next to any Node 20+ host, point ow/web at",
  "ws://your-host:PORT, and keep the --data file for durability.",
].join("\n");

// bin entrypoint
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    process.exit(0);
  }
  const get = (name: string): string | undefined => {
    const hit = argv.find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : undefined;
  };
  const port = Number(get("port") ?? 7284);
  const host = get("host") ?? "0.0.0.0";
  const dataPath = get("data");
  startRelay(port, host, { dataPath }).then((h) => {
    console.log(`ow-relay listening on ws://${host}:${h.port}${dataPath ? ` (persisting to ${dataPath})` : ""}`);
  });
}