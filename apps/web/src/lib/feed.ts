/**
 * Relay-backed feed hooks (Discover/Search/Detail) + social helpers.
 *
 * Connects a RelayPool to the configured relays (default ws://127.0.0.1:7777),
 * REQs the relevant kinds, parses + signature-verifies each event via core,
 * and caches results in localStorage (TTL + stale-while-revalidate) so the
 * pages keep working when the relay pool is unreachable (PRD §6 offline-first).
 */
import { useEffect, useState } from "react";
import { finalizeEvent, type Event, type EventTemplate } from "nostr-tools";
import {
  RelayPool,
  parseModelEvent,
  parseCommentEvent,
  parseSeedingStatusEvent,
  buildCommentTags,
  buildSeedingStatusTags,
  buildReportTags,
  COMMENT_EVENT_KIND,
  SEEDING_STATUS_KIND,
  REPORT_EVENT_KIND,
  isNip07Available,
  signWithNip07,
  loadOrCreateLocalKey,
  type ParsedModelEvent,
  type ParsedCommentEvent,
  type ParsedSeedingStatus,
  type CommentInput,
  type SeedingStatusInput,
  type ReportInput,
  type PublishResult,
} from "@openweights/core";
import { loadRelays } from "./store";
import { cacheGet, cacheSet } from "./cache";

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
  const cacheKey = `models:${tagKey}`;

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
        connectErr = err instanceof Error ? err.message : String(err);
      }
      if (cancelled) return;

      const opened = pool.connectedRelays.length;
      setConnectedRelays(opened);
      if (opened === 0) {
        // Offline-first: serve the cached snapshot when stale.
        const cached = cacheGet<ParsedModelEvent[]>(cacheKey);
        if (cached && cached.data.length > 0) {
          setModels(cached.data);
          setStatus("degraded");
          setError(
            connectErr ??
              `relay unreachable — showing cached snapshot (${cached.data.length} events)`,
          );
        } else {
          setStatus("error");
          setError(
            connectErr ??
              `no relay reachable (configured: ${relays.join(", ")}) — add one in Settings`,
          );
        }
        pool.close();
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
      cacheSet(cacheKey, parsed);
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

// ---------------------------------------------------------------------------
// Signing + publishing helpers (NIP-07 preferred, local key fallback)
// ---------------------------------------------------------------------------

async function signTemplate(template: EventTemplate): Promise<Event> {
  if (isNip07Available()) return signWithNip07(template);
  const { secretKey } = loadOrCreateLocalKey();
  return finalizeEvent(template, secretKey);
}

async function publishEvent(event: Event): Promise<PublishResult> {
  const relays = loadRelays();
  const pool = new RelayPool(relays, { timeoutMs: 4000 });
  try {
    await pool.connect();
  } catch {
    /* partial connect ok */
  }
  if (pool.connectedRelays.length === 0) {
    pool.close();
    throw new Error("no relay reachable — cannot publish");
  }
  const result = await pool.publish(event);
  pool.close();
  return result;
}

/** Post a signed kind-2004 comment on a model event. */
export async function postComment(input: CommentInput): Promise<PublishResult> {
  const template: EventTemplate = {
    kind: COMMENT_EVENT_KIND,
    created_at: Math.floor(Date.now() / 1000),
    tags: buildCommentTags(input),
    content: input.content,
  };
  return publishEvent(await signTemplate(template));
}

/** Publish a signed kind-2005 "I'm seeding this" status. */
export async function publishSeedingStatus(
  input: SeedingStatusInput,
): Promise<PublishResult> {
  const template: EventTemplate = {
    kind: SEEDING_STATUS_KIND,
    created_at: Math.floor(Date.now() / 1000),
    tags: buildSeedingStatusTags(input),
    content: input.note ?? "",
  };
  return publishEvent(await signTemplate(template));
}

/** Publish a signed kind-1984 NIP-56 report. */
export async function publishReport(input: ReportInput): Promise<PublishResult> {
  const template: EventTemplate = {
    kind: REPORT_EVENT_KIND,
    created_at: Math.floor(Date.now() / 1000),
    tags: buildReportTags(input),
    content: "",
  };
  return publishEvent(await signTemplate(template));
}

// ---------------------------------------------------------------------------
// Comments (kind 2004) — newest first, cached
// ---------------------------------------------------------------------------

export interface UseCommentsResult {
  comments: ParsedCommentEvent[];
  status: FeedStatus;
}

export function useComments(rootEventId: string): UseCommentsResult {
  const [comments, setComments] = useState<ParsedCommentEvent[]>([]);
  const [status, setStatus] = useState<FeedStatus>("connecting");

  useEffect(() => {
    if (!rootEventId) return;
    let cancelled = false;
    const cacheKey = `comments:${rootEventId}`;
    const relays = loadRelays();
    const pool = new RelayPool(relays, { timeoutMs: 4000 });

    (async () => {
      let opened = 0;
      try {
        await pool.connect();
        opened = pool.connectedRelays.length;
      } catch {
        /* partial */
      }
      if (cancelled) return;
      if (opened === 0) {
        const cached = cacheGet<ParsedCommentEvent[]>(cacheKey);
        if (cached) {
          setComments(cached.data);
          setStatus("degraded");
        } else {
          setStatus("error");
        }
        pool.close();
        return;
      }
      const events = await pool.query({
        kinds: [COMMENT_EVENT_KIND],
        "#e": [rootEventId],
      });
      if (cancelled) return;
      const parsed = events
        .map(parseCommentEvent)
        .filter((e): e is ParsedCommentEvent => e !== null);
      parsed.sort((a, b) => b.event.created_at - a.event.created_at);
      cacheSet(cacheKey, parsed);
      setComments(parsed);
      setStatus(opened < relays.length ? "degraded" : "open");
      pool.close();
    })();

    return () => {
      cancelled = true;
      pool.close();
    };
  }, [rootEventId]);

  return { comments, status };
}

// ---------------------------------------------------------------------------
// Seeding status (kind 2005) — newest first, cached
// ---------------------------------------------------------------------------

export interface UseSeedingStatusResult {
  statuses: ParsedSeedingStatus[];
  status: FeedStatus;
}

export function useSeedingStatus(infoHashHex: string): UseSeedingStatusResult {
  const [statuses, setStatuses] = useState<ParsedSeedingStatus[]>([]);
  const [status, setStatus] = useState<FeedStatus>("connecting");

  useEffect(() => {
    if (!infoHashHex) return;
    let cancelled = false;
    const cacheKey = `seeding:${infoHashHex}`;
    const relays = loadRelays();
    const pool = new RelayPool(relays, { timeoutMs: 4000 });

    (async () => {
      let opened = 0;
      try {
        await pool.connect();
        opened = pool.connectedRelays.length;
      } catch {
        /* partial */
      }
      if (cancelled) return;
      if (opened === 0) {
        const cached = cacheGet<ParsedSeedingStatus[]>(cacheKey);
        if (cached) {
          setStatuses(cached.data);
          setStatus("degraded");
        } else {
          setStatus("error");
        }
        pool.close();
        return;
      }
      const events = await pool.query({
        kinds: [SEEDING_STATUS_KIND],
        "#x": [infoHashHex],
      });
      if (cancelled) return;
      const parsed = events
        .map(parseSeedingStatusEvent)
        .filter((e): e is ParsedSeedingStatus => e !== null);
      parsed.sort((a, b) => b.event.created_at - a.event.created_at);
      cacheSet(cacheKey, parsed);
      setStatuses(parsed);
      setStatus(opened < relays.length ? "degraded" : "open");
      pool.close();
    })();

    return () => {
      cancelled = true;
      pool.close();
    };
  }, [infoHashHex]);

  return { statuses, status };
}

// ---------------------------------------------------------------------------
// Publisher lightning address (kind 0 profile → lud16)
// ---------------------------------------------------------------------------

export interface PublisherLightning {
  lud16: string | null;
  name: string | null;
  displayName: string | null;
}

export async function fetchPublisherLightning(
  pubkey: string,
): Promise<PublisherLightning | null> {
  const relays = loadRelays();
  const pool = new RelayPool(relays, { timeoutMs: 4000 });
  try {
    await pool.connect();
  } catch {
    /* partial */
  }
  if (pool.connectedRelays.length === 0) {
    pool.close();
    return null;
  }
  const events = await pool.query({ kinds: [0], authors: [pubkey] });
  pool.close();
  const latest = events.sort((a, b) => b.created_at - a.created_at)[0];
  if (!latest) return null;
  try {
    const profile = JSON.parse(latest.content);
    return {
      lud16: typeof profile.lud16 === "string" ? profile.lud16 : null,
      name: typeof profile.name === "string" ? profile.name : null,
      displayName:
        typeof profile.display_name === "string" ? profile.display_name : null,
    };
  } catch {
    return null;
  }
}