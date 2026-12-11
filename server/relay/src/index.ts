#!/usr/bin/env node
/**
 * Minimal self-hostable Nostr relay (PRD §4 "Relays", §9 roadmap).
 * In-memory store, strict signature verification on ingest (PRD §6),
 * NIP-01 messages: EVENT / REQ / EVENT / EOSE / OK / CLOSE.
 *
 * Exposed both as a library (startRelay) for e2e tests and as a bin.
 */

import { WebSocketServer, type WebSocket } from "ws";
import { verifyEvent, type Event } from "nostr-tools";
import { fileURLToPath } from "node:url";

const MAX_STORED = 10_000;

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

export interface RelayHandle {
  port: number;
  url: string;
  eventCount(): number;
  close(): Promise<void>;
}

export async function startRelay(port = 0, host = "127.0.0.1"): Promise<RelayHandle> {
  const stored: Event[] = [];
  const wss = new WebSocketServer({ port, host });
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
          stored.push(event);
          if (stored.length > MAX_STORED) stored.splice(0, stored.length - MAX_STORED);
          ws.send(JSON.stringify(["OK", event.id, true, ""]));
          sendToSubscribers(event);
        } else {
          ws.send(JSON.stringify(["OK", event.id ?? "", false, "invalid: bad signature"]));
        }
      } else if (type === "REQ" && typeof rest[0] === "string" && rest.length >= 2) {
        const [subId, ...filters] = rest as [string, ...Record<string, any>[]];
        subs.get(ws)?.set(subId, filters);
        for (const filter of filters) {
          for (const event of stored) {
            if (matchesFilter(event, filter)) {
              ws.send(JSON.stringify(["EVENT", subId, event]));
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

// bin entrypoint
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const portArg = process.argv.find((a) => a.startsWith("--port="));
  const port = portArg ? Number(portArg.slice("--port=".length)) : 7284;
  startRelay(port, "0.0.0.0").then((h) => {
    console.log(`ow-relay listening on ws://0.0.0.0:${h.port}`);
  });
}