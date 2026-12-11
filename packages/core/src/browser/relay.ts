/**
 * Browser-safe relay-pool client (PRD §4/§5.2): connects to N relays,
 * publishes signed events (NIP-01 ["EVENT"]) and runs queries (["REQ"])
 * collecting and signature-verifying responses.
 *
 * Transport is injectable: by default the ambient `globalThis.WebSocket`
 * (browser) is used; pass `{ socketFactory }` to plug in `ws` or a mock in
 * node/test contexts. The node-flavored variant lives in ../relay.ts and is
 * exported from the `@openweights/core/node` subpath.
 */

import { verifyEvent, type Event } from "nostr-tools";

/** Minimal ws-compatible socket surface RelayPool needs. */
export interface RelaySocket {
  send(data: string): void;
  close(): void;
  /** node `ws` style; absent on browser sockets */
  on?(event: string, listener: (...args: any[]) => void): void;
  terminate?(): void;
  onopen?: ((ev: unknown) => void) | null;
  onmessage?: ((ev: { data: unknown }) => void) | null;
  onerror?: ((ev: unknown) => void) | null;
  onclose?: ((ev: unknown) => void) | null;
}

export type RelaySocketFactory = (url: string) => RelaySocket;

export interface RelayPoolOptions {
  /** per-relay/per-query timeout in ms */
  timeoutMs?: number;
  /** override socket construction (default: global WebSocket) */
  socketFactory?: RelaySocketFactory;
}

/** Default factory: ambient browser/Node-2x WebSocket. */
export const globalWebSocketFactory: RelaySocketFactory = (url) => {
  const WS = (globalThis as any).WebSocket;
  if (!WS) {
    throw new Error(
      "RelayPool: no WebSocket available — pass options.socketFactory (e.g. the ws module) or run in a browser",
    );
  }
  return new WS(url) as RelaySocket;
};

interface PublishWaiters {
  accepted: Set<string>;
  rejected: Set<string>;
  resolve: (r: PublishResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface PendingQuery {
  subId: string;
  events: Event[];
  relaysSeenEose: number;
  relayCount: number;
  resolve: (events: Event[]) => void;
  timer: ReturnType<typeof setTimeout>;
}

function messageToString(data: unknown): string | null {
  if (typeof data === "string") return data;
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data);
  return null;
}

export class RelayPool {
  private sockets = new Map<string, RelaySocket>();
  private queries = new Map<string, PendingQuery>();
  private publishWaiters = new Map<string, PublishWaiters>();
  private timeoutMs: number;
  private socketFactory: RelaySocketFactory;

  constructor(
    public readonly relayUrls: string[],
    options: RelayPoolOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.socketFactory = options.socketFactory ?? globalWebSocketFactory;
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
            let ws: RelaySocket;
            try {
              ws = this.socketFactory(url);
            } catch (err) {
              reject(err as Error);
              return;
            }
            const timer = setTimeout(() => {
              ws.terminate?.();
              ws.close();
              reject(new Error(`relay connect timeout: ${url}`));
            }, this.timeoutMs);
            ws.onopen = () => {
              clearTimeout(timer);
              this.sockets.set(url, ws);
              this.attach(url, ws);
              resolve();
            };
            ws.onerror = (err) => {
              clearTimeout(timer);
              reject(err instanceof Error ? err : new Error(`relay connect error: ${url}`));
            };
          }),
      ),
    );
  }

  private attach(url: string, ws: RelaySocket): void {
    ws.onmessage = (ev) => {
      const text = messageToString(ev?.data);
      if (text === null) return;
      let msg: unknown;
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }
      if (!Array.isArray(msg)) return;
      const [type, ...rest] = msg as [string, ...unknown[]];
      if (
        type === "EVENT" &&
        typeof rest[0] === "string" &&
        rest[1] &&
        typeof rest[1] === "object"
      ) {
        const q = this.queries.get(rest[0] as string);
        const ev = rest[1] as Event;
        if (q && verifyEvent(ev)) q.events.push(ev);
      } else if (type === "EOSE" && typeof rest[0] === "string") {
        const q = this.queries.get(rest[0]);
        if (q) {
          q.relaysSeenEose += 1;
          if (q.relaysSeenEose >= q.relayCount) this.finishQuery(q);
        }
      } else if (
        type === "OK" &&
        typeof rest[0] === "string" &&
        typeof rest[1] === "boolean"
      ) {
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
    };
    ws.onclose = () => {
      this.sockets.delete(url);
    };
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
        timer: setTimeout(
          () => this.finishPublish(event.id, waiters),
          this.timeoutMs,
        ),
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