/**
 * Small relay-pool client (PRD §4/§5.2): connects to N relays over
 * WebSocket, publishes signed events (NIP-01 ["EVENT"]) and runs queries
 * (["REQ"]) collecting and signature-verifying responses.
 *
 * Deliberately minimal — no NIP-13/WoS, no auto-reconnect; enough for the
 * MVP client and the local relay in server/relay.
 */

import WebSocket from "ws";
import { verifyEvent, type Event } from "nostr-tools";

export interface RelayPoolOptions {
  /** per-relay/per-query timeout in ms */
  timeoutMs?: number;
}

interface PublishWaiters {
  accepted: Set<string>;
  rejected: Set<string>;
  resolve: (r: PublishResult) => void;
  timer: NodeJS.Timeout;
}

interface PendingQuery {
  subId: string;
  events: Event[];
  seen: Set<string>;
  relaysSeenEose: number;
  relayCount: number;
  resolve: (events: Event[]) => void;
  timer: NodeJS.Timeout;
}

export class RelayPool {
  private sockets = new Map<string, WebSocket>();
  private queries = new Map<string, PendingQuery>();
  private publishWaiters = new Map<string, PublishWaiters>();
  private timeoutMs: number;

  constructor(public readonly relayUrls: string[], options: RelayPoolOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 5000;
  }

  get connectedRelays(): string[] {
    return [...this.sockets.keys()];
  }

  /** Connect to every configured relay. Rejects if any relay fails. */
  async connect(): Promise<void> {
    await Promise.all(
      this.relayUrls.map(
        (url) =>
          new Promise<void>((resolve, reject) => {
            const ws = new WebSocket(url);
            const timer = setTimeout(() => {
              ws.terminate();
              reject(new Error(`relay connect timeout: ${url}`));
            }, this.timeoutMs);
            ws.on("open", () => {
              clearTimeout(timer);
              this.sockets.set(url, ws);
              this.attach(url, ws);
              resolve();
            });
            ws.on("error", (err) => {
              clearTimeout(timer);
              reject(err);
            });
          }),
      ),
    );
  }

  private attach(url: string, ws: WebSocket): void {
    ws.on("message", (data) => {
      let msg: unknown;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (!Array.isArray(msg)) return;
      const [type, ...rest] = msg as [string, ...unknown[]];
      if (type === "EVENT" && typeof rest[0] === "string" && rest[1] && typeof rest[1] === "object") {
        const q = this.queries.get(rest[0] as string);
        const ev = rest[1] as Event;
        if (q && typeof ev.id === "string" && !q.seen.has(ev.id) && verifyEvent(ev)) {
          q.seen.add(ev.id);
          q.events.push(ev);
        }
      } else if (type === "EOSE" && typeof rest[0] === "string") {
        const q = this.queries.get(rest[0]);
        if (q) {
          q.relaysSeenEose += 1;
          if (q.relaysSeenEose >= q.relayCount) this.finishQuery(q);
        }
      } else if (type === "OK" && typeof rest[0] === "string" && typeof rest[1] === "boolean") {
        const w = this.publishWaiters.get(rest[0]);
        if (w) {
          if (rest[1]) w.accepted.add(url);
          else w.rejected.add(url);
          if (w.accepted.size + w.rejected.size >= this.sockets.size) {
            this.finishPublish(rest[0] as string, w);
          }
        }
      }
      // NOTICE / CLOSED ignored for MVP
    });
    ws.on("close", () => {
      this.sockets.delete(url);
    });
  }

  private finishQuery(q: PendingQuery): void {
    clearTimeout(q.timer);
    this.queries.delete(q.subId);
    q.resolve(q.events);
  }

  private finishPublish(eventId: string, w: PublishWaiters): void {
    clearTimeout(w.timer);
    if (this.publishWaiters.get(eventId) === w) this.publishWaiters.delete(eventId);
    w.resolve({
      accepted: w.accepted.size > 0,
      acceptedBy: [...w.accepted],
      rejectedBy: [...w.rejected],
    });
  }

  /** Publish a signed event; resolves once every relay answered OK (or timeout). */
  publish(event: Event): Promise<PublishResult> {
    return new Promise((resolve) => {
      if (this.sockets.size === 0) {
        resolve({ accepted: false, acceptedBy: [], rejectedBy: [] });
        return;
      }
      const waiters: PublishWaiters = {
        accepted: new Set<string>(),
        rejected: new Set<string>(),
        resolve,
        timer: setTimeout(() => this.finishPublish(event.id, waiters), this.timeoutMs),
      };
      this.publishWaiters.set(event.id, waiters);
      const payload = JSON.stringify(["EVENT", event]);
      for (const ws of this.sockets.values()) ws.send(payload);
    });
  }

  /** REQ a filter on every relay; returns signature-verified events. */
  query(filter: Record<string, unknown>): Promise<Event[]> {
    return new Promise((resolve) => {
      if (this.sockets.size === 0) {
        resolve([]);
        return;
      }
      const subId = `sub-${Math.random().toString(36).slice(2, 10)}`;
      const timer = setTimeout(() => this.finishQuery(q), this.timeoutMs);
      const q: PendingQuery = {
        subId,
        events: [],
        seen: new Set<string>(),
        relaysSeenEose: 0,
        relayCount: this.sockets.size,
        resolve,
        timer,
      };
      this.queries.set(subId, q);
      const payload = JSON.stringify(["REQ", subId, filter]);
      for (const ws of this.sockets.values()) ws.send(payload);
    });
  }

  close(): void {
    for (const ws of this.sockets.values()) {
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    }
    this.sockets.clear();
  }
}

export interface PublishResult {
  accepted: boolean;
  acceptedBy: string[];
  rejectedBy: string[];
}