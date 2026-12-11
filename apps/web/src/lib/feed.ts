/**
 * Relay-backed kind-2003 feed hook (Discover/Search/Detail).
 *
 * Connects a RelayPool to the configured relays (default ws://127.0.0.1:7777),
 * REQs kinds:[2003] (optionally narrowed by a tag filter), parses + signature-
 * verifies each event via core's parseModelEvent, and caches results by
 * infohash so the detail page can resolve an event without a second round-trip
 * (falls back to a #x tag query when not cached).
 */
import { useEffect, useState } from "react";
import {
  RelayPool,
  parseModelEvent,
  type ParsedModelEvent,
} from "@openweights/core";
import { loadRelays } from "./store";

export type FeedStatus = "connecting" | "open" | "degraded" | "closed" | "error";

const cache = new Map<string, ParsedModelEvent>();

export function getCachedModel(infoHashHex: string): ParsedModelEvent | undefined {
  return cache.get(infoHashHex.toLowerCase());
}

export interface UseModelFeedOptions {
  /** narrow the REQ by a tag, e.g. { x: [infohashHex] } */
  tagFilter?: Record<string, string[]>;
}

export interface UseModelFeedResult {
  models: ParsedModelEvent[];
  status: FeedStatus;
  connectedRelays: number;
  error: string | null;
}

export function useModelFeed(
  options: UseModelFeedOptions = {},
): UseModelFeedResult {
  const [models, setModels] = useState<ParsedModelEvent[]>([]);
  const [status, setStatus] = useState<FeedStatus>("connecting");
  const [connectedRelays, setConnectedRelays] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const tagKey = JSON.stringify(options.tagFilter ?? null);

  useEffect(() => {
    let cancelled = false;
    setStatus("connecting");
    setError(null);
    setModels([]);

    const relays = loadRelays();
    const pool = new RelayPool(relays, { timeoutMs: 4000 });

    (async () => {
      let connectErr: string | null = null;
      try {
        await pool.connect();
      } catch (err) {
        // Partial connect: proceed with whatever relays actually opened.
        connectErr = err instanceof Error ? err.message : String(err);
      }
      if (cancelled) return;

      const opened = pool.connectedRelays.length;
      setConnectedRelays(opened);
      if (opened === 0) {
        setStatus("error");
        setError(
          connectErr ??
            `no relay reachable (configured: ${relays.join(", ")}) — add one in Settings`,
        );
        return;
      }
      setStatus(opened < relays.length ? "degraded" : "open");

      const filter: Record<string, unknown> = { kinds: [2003] };
      const tf = options.tagFilter ?? {};
      for (const [name, values] of Object.entries(tf)) filter[`#${name}`] = values;

      const events = await pool.query(filter);
      if (cancelled) return;

      const parsed = events
        .map(parseModelEvent)
        .filter((e): e is ParsedModelEvent => e !== null);
      // Recency sort (newest first) — PRD §5.2 Discover.
      parsed.sort((a, b) => b.event.created_at - a.event.created_at);
      for (const p of parsed) cache.set(p.infoHashHex, p);
      setModels(parsed);
    })();

    return () => {
      cancelled = true;
      pool.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tagKey]);

  return { models, status, connectedRelays, error };
}