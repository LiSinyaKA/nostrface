/**
 * Relay-backed feed hooks (Discover/Search/Detail) + social helpers.
 *
 * Connects a RelayPool to the configured relays (default ws://127.0.0.1:7777),
 * REQs the relevant kinds, parses + signature-verifies each event via core,
 * and caches results in localStorage (TTL + stale-while-revalidate) so the
 * pages keep working when the relay pool is unreachable (PRD §6 offline-first).
 */
import { useEffect, useMemo, useRef, useState } from "react";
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
  SWARM_HEALTH_KIND,
  TRACKER_SCRAPE_SOURCE,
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
} from "@nostrface/core";
import { loadFollows, loadRelays } from "./store";
import { buildHealthIndex, EMPTY_HEALTH_INDEX, type HealthIndex } from "./health";
import { cacheGet, cacheSet } from "./cache";

/** Shared in-flight promise for the edge-cached signed-event HTTP snapshot (/api/catalog.json).
 *  Only used on clearnet when wss://relay.nostrface.co is in the configured relay list;
 *  every event is still cryptographically Schnorr-verified client-side via parseModelEvent / buildHealthIndex. */
interface HttpSnapshot {
  generatedAt: number;
  models: Event[];
  health: Event[];
}
let httpSnapshotPromise: Promise<HttpSnapshot | null> | null = null;
function fetchDefaultHttpSnapshot(relays: string[]): Promise<HttpSnapshot | null> {
  if (import.meta.env.DEV) return Promise.resolve(null);
  if (typeof window === "undefined" || window.location.hostname.endsWith(".onion")) {
    return Promise.resolve(null);
  }
  if (!relays.some((r) => r.includes("relay.nostrface.co"))) {
    return Promise.resolve(null);
  }
  if (!httpSnapshotPromise) {
    httpSnapshotPromise = fetch("/api/catalog.json", {
      headers: { Accept: "application/json" },
    })
      .then((res) => (res.ok ? (res.json() as Promise<HttpSnapshot>) : null))
      .catch(() => null);
  }
  return httpSnapshotPromise;
}

export type FeedStatus = "connecting" | "open" | "degraded" | "closed" | "error";

const cache = new Map<string, ParsedModelEvent>();

export function getCachedModel(infoHashHex: string): ParsedModelEvent | undefined {
  return cache.get(infoHashHex.toLowerCase());
}

export interface CatalogIndex {
  byModelId: Map<string, ParsedModelEvent>;
  byRepoName: Map<string, ParsedModelEvent[]>;
  orgs: Set<string>;
  allModelIds: string[];
}

export function buildCatalogIndex(models: Iterable<ParsedModelEvent>): CatalogIndex {
  const byModelId = new Map<string, ParsedModelEvent>();
  const byRepoName = new Map<string, ParsedModelEvent[]>();
  const orgs = new Set<string>();
  const allModelIds: string[] = [];

  for (const m of models) {
    const id = m.modelId.toLowerCase();
    const prev = byModelId.get(id);
    if (!prev || m.event.created_at > prev.event.created_at) {
      byModelId.set(id, m);
    }
  }

  for (const [id, m] of byModelId) {
    allModelIds.push(id);
    const slash = id.indexOf("/");
    if (slash > 0) {
      orgs.add(id.slice(0, slash));
      const repo = id.slice(slash + 1);
      const list = byRepoName.get(repo);
      if (list) list.push(m);
      else byRepoName.set(repo, [m]);
    }
  }

  return { byModelId, byRepoName, orgs, allModelIds };
}

function hydrateCacheFromLocalStorage(): void {
  const cachedInit = cacheGet<Event[]>(`models:${FEED_CACHE_VERSION}:null`);
  if (!cachedInit || !Array.isArray(cachedInit.data)) return;
  for (const p of parseAll(cachedInit.data)) {
    const key = p.infoHashHex.toLowerCase();
    if (!cache.has(key)) cache.set(key, p);
  }
}

/**
 * Lightweight catalog index for in-site link resolution (e.g., rewriting Hugging Face
 * URLs inside README.md Model Cards to direct `/model/:infohash` or `/search?q=...` links).
 * Reuses the in-memory feed cache, localStorage SWR cache, and the shared edge snapshot.
 */
export function useCatalogIndex(): CatalogIndex {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (cache.size < 20) {
      const before = cache.size;
      hydrateCacheFromLocalStorage();
      if (cache.size > before) setVersion((v) => v + 1);
    }

    if (cache.size >= 20) return;

    let cancelled = false;
    const relays = loadRelays();
    fetchDefaultHttpSnapshot(relays).then((snap) => {
      if (cancelled || !snap || !Array.isArray(snap.models) || snap.models.length === 0) return;
      const before = cache.size;
      for (const p of parseAll(snap.models)) {
        cache.set(p.infoHashHex.toLowerCase(), p);
      }
      if (cache.size > before) setVersion((v) => v + 1);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  return useMemo(() => buildCatalogIndex(cache.values()), [version]);
}

/**
 * Feed cache schema version. v1 stored ParsedModelEvent objects, which lack
 * the P2P-slice fields (type/formats/totalSize/trackers/webSeedEntries…).
 * v2 stores the raw signed events and re-parses them on read with the
 * current core parser, so new fields always exist and cached events are
 * re-verified (a tampered localStorage entry fails the signature check).
 */
const FEED_CACHE_VERSION = "v2";

/** Initial REQ `limit`; older events are fetched with an `until` cursor. */
export const FEED_PAGE_LIMIT = 2500;

/** Per-page REQ limit; `localStorage["openweights:feedLimit"]` overrides it
 *  (handy for exercising the `until` cursor against a small relay). */
function feedPageLimit(): number {
  try {
    const n = Number(globalThis.localStorage?.getItem("openweights:feedLimit"));
    if (Number.isInteger(n) && n > 0) return n;
  } catch {
    /* no storage */
  }
  return FEED_PAGE_LIMIT;
}

function parseAll(events: Event[]): ParsedModelEvent[] {
  const seen = new Set<string>();
  const out: ParsedModelEvent[] = [];
  for (const ev of events) {
    if (!ev || seen.has(ev.id)) continue;
    seen.add(ev.id);
    let p: ParsedModelEvent | null = null;
    try {
      p = parseModelEvent(ev);
    } catch {
      p = null;
    }
    if (p) out.push(p);
  }
  // Recency sort (newest first) — PRD §5.2 Discover.
  out.sort((a, b) => b.event.created_at - a.event.created_at);
  return out;
}

export interface UseModelFeedOptions {
  /** narrow the REQ by a tag, e.g. { x: [infohashHex] } */
  tagFilter?: Record<string, string[]>;
  /** REQ limit per page (default FEED_PAGE_LIMIT) */
  limit?: number;
}

export interface UseModelFeedResult {
  models: ParsedModelEvent[];
  status: FeedStatus;
  connectedRelays: number;
  error: string | null;
  /** the last relay page was full, so older events probably exist */
  hasMore: boolean;
  loadingOlder: boolean;
  /** fetch the next page of older events (`until` = oldest cached created_at) */
  loadOlder: () => Promise<number>;
}

export function useModelFeed(
  options: UseModelFeedOptions = {},
): UseModelFeedResult {
  const [models, setModels] = useState<ParsedModelEvent[]>([]);
  const [status, setStatus] = useState<FeedStatus>("connecting");
  const [connectedRelays, setConnectedRelays] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const rawRef = useRef<Event[]>([]);

  const limit = options.limit ?? feedPageLimit();
  const tagKey = JSON.stringify(options.tagFilter ?? null);
  const cacheKey = `models:${FEED_CACHE_VERSION}:${tagKey}`;

  const baseFilter = (): Record<string, unknown> => {
    const filter: Record<string, unknown> = { kinds: [2003] };
    const tf = options.tagFilter ?? {};
    for (const [name, values] of Object.entries(tf)) filter[`#${name}`] = values;
    return filter;
  };

  const commit = (raw: Event[]) => {
    const parsed = parseAll(raw);
    rawRef.current = parsed.map((p) => p.event);
    for (const p of parsed) cache.set(p.infoHashHex.toLowerCase(), p);
    cacheSet(cacheKey, rawRef.current);
    setModels(parsed);
    return parsed;
  };

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setHasMore(false);

    // SWR: hydrate immediately from verified localStorage snapshot if present
    const cachedInit = cacheGet<Event[]>(cacheKey);
    const hydrated =
      cachedInit && Array.isArray(cachedInit.data) ? parseAll(cachedInit.data) : [];
    if (hydrated.length > 0) {
      rawRef.current = hydrated.map((p) => p.event);
      for (const p of hydrated) cache.set(p.infoHashHex.toLowerCase(), p);
      setModels(hydrated);
      setStatus("degraded");
    } else {
      rawRef.current = [];
      setModels([]);
      setStatus("connecting");
    }

    const relays = loadRelays();
    const pool = new RelayPool(relays, { timeoutMs: 15000 });
    let hasSnapshot = hydrated.length > 0;

    // Fast HTTPS edge bootstrap (verified locally via Schnorr signatures in parseAll)
    if (!options.tagFilter) {
      fetchDefaultHttpSnapshot(relays).then((snap) => {
        if (cancelled || !snap || !Array.isArray(snap.models) || snap.models.length === 0) return;
        if (rawRef.current.length === 0) {
          const parsed = commit(snap.models);
          if (parsed.length > 0) {
            hasSnapshot = true;
            setStatus("open");
            setConnectedRelays((c) => Math.max(c, 1));
          }
        }
      });
    } else if (options.tagFilter.x?.length) {
      const targetHashes = new Set(options.tagFilter.x.map((h) => h.toLowerCase()));
      fetchDefaultHttpSnapshot(relays).then((snap) => {
        if (cancelled || !snap || !Array.isArray(snap.models)) return;
        if (rawRef.current.length === 0) {
          const matched = snap.models.filter((ev) =>
            ev.tags.some(
              (t) =>
                (t[0] === "x" && targetHashes.has(t[1]?.toLowerCase() ?? "")) ||
                (t[0] === "i" &&
                  t[1]?.toLowerCase().startsWith("btmh:1220") &&
                  targetHashes.has(t[1].slice(9).toLowerCase())),
            ),
          );
          if (matched.length > 0) {
            commit(matched);
            hasSnapshot = true;
            setStatus("open");
          }
        }
      });
    }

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
        if (hasSnapshot || rawRef.current.length > 0) {
          setStatus("degraded");
          if (rawRef.current.length === 0) {
            setError(
              connectErr ??
                `relay unreachable — showing cached snapshot`,
            );
          }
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

      const events = await pool.query({ ...baseFilter(), limit });
      pool.close();
      if (cancelled) return;
      if (events.length > 0 || rawRef.current.length === 0) {
        setHasMore(events.length >= limit);
        commit(events);
      }
      setStatus(opened < relays.length ? "degraded" : "open");
    })();

    return () => {
      cancelled = true;
      pool.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tagKey, limit]);

  const loadOlder = async (): Promise<number> => {
    if (loadingOlder) return 0;
    const raw = rawRef.current;
    if (raw.length === 0) return 0;
    const oldest = raw.reduce((min, e) => Math.min(min, e.created_at), Infinity);
    setLoadingOlder(true);
    const relays = loadRelays();
    const pool = new RelayPool(relays, { timeoutMs: 4000 });
    try {
      try {
        await pool.connect();
      } catch {
        /* partial connect ok */
      }
      if (pool.connectedRelays.length === 0) {
        setHasMore(false);
        return 0;
      }
      // `until` is inclusive, so events sharing the oldest timestamp come back
      // again; they are de-duplicated by id in parseAll.
      const events = await pool.query({ ...baseFilter(), until: oldest, limit });
      const known = new Set(raw.map((e) => e.id));
      const fresh = events.filter((e) => !known.has(e.id));
      if (fresh.length === 0 || events.length < limit) setHasMore(false);
      const before = raw.length;
      const merged = commit([...raw, ...fresh]);
      return merged.length - before;
    } finally {
      pool.close();
      setLoadingOlder(false);
    }
  };

  return { models, status, connectedRelays, error, hasMore, loadingOlder, loadOlder };
}

// ---------------------------------------------------------------------------
// Swarm health (kind 2005 tracker-scrape reports)
// ---------------------------------------------------------------------------

const HEALTH_CACHE_KEY = "health:v1";
const HEALTH_LIMIT = 2500;

export interface UseSwarmHealthResult {
  index: HealthIndex;
  status: FeedStatus;
}

/**
 * Latest tracker-scrape reports per infohash. Reports are trusted only when
 * the trust classifier rates the reporter "verified" (followed pubkey);
 * everything else is kept as "claimed".
 */
export function useSwarmHealth(): UseSwarmHealthResult {
  const [events, setEvents] = useState<Event[]>([]);
  const [status, setStatus] = useState<FeedStatus>("connecting");
  const [follows] = useState<string[]>(() => loadFollows());

  useEffect(() => {
    let cancelled = false;

    // SWR: hydrate health cache immediately
    const cachedInit = cacheGet<Event[]>(HEALTH_CACHE_KEY);
    if (cachedInit && Array.isArray(cachedInit.data) && cachedInit.data.length > 0) {
      setEvents(cachedInit.data);
      setStatus("degraded");
    }

    const relays = loadRelays();
    const pool = new RelayPool(relays, { timeoutMs: 12000 });

    // Fast HTTPS edge bootstrap for swarm health (signed kind-2005 events, verified locally)
    let gotHttpHealth = false;
    fetchDefaultHttpSnapshot(relays).then((snap) => {
      if (cancelled || !snap || !Array.isArray(snap.health) || snap.health.length === 0) return;
      gotHttpHealth = true;
      cacheSet(HEALTH_CACHE_KEY, snap.health);
      setEvents((cur) => (cur.length === 0 ? snap.health : cur));
      setStatus("open");
    });

    (async () => {
      let opened = 0;
      try {
        await pool.connect();
      } catch {
        /* partial */
      }
      opened = pool.connectedRelays.length;
      if (cancelled) return;
      if (opened === 0) {
        if (gotHttpHealth || (cachedInit && Array.isArray(cachedInit.data) && cachedInit.data.length > 0)) {
          setStatus("degraded");
        } else {
          setStatus("error");
        }
        pool.close();
        return;
      }
      const raw = await pool.query({ kinds: [SWARM_HEALTH_KIND], limit: HEALTH_LIMIT });
      pool.close();
      if (cancelled) return;
      // Keep only the newest tracker-scrape report per (pubkey, infohash)
      const latestByPair = new Map<string, Event>();
      for (const e of raw) {
        if (!e.tags.some((t) => t[0] === "source" && t[1] === TRACKER_SCRAPE_SOURCE)) continue;
        const xTag = e.tags.find((t) => t[0] === "x")?.[1]?.toLowerCase();
        if (!xTag) continue;
        const pairKey = `${e.pubkey}:${xTag}`;
        const prev = latestByPair.get(pairKey);
        if (!prev || e.created_at > prev.created_at) {
          latestByPair.set(pairKey, e);
        }
      }
      const reports = Array.from(latestByPair.values());
      cacheSet(HEALTH_CACHE_KEY, reports);
      setEvents(reports);
      setStatus(opened < relays.length ? "degraded" : "open");
    })();
    return () => {
      cancelled = true;
      pool.close();
    };
  }, []);

  const index = useMemo(
    () => (events.length > 0 ? buildHealthIndex(events, follows) : EMPTY_HEALTH_INDEX),
    [events, follows],
  );
  return { index, status };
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
    const cacheKey = `seeding:v2:${infoHashHex}`;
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
        .filter(
          (e) => !e.tags.some((t) => t[0] === "source" && t[1] === TRACKER_SCRAPE_SOURCE),
        )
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
// Publisher profile & NIP-05 verification (kind 0 profile)
// ---------------------------------------------------------------------------

export interface PublisherLightning {
  lud16: string | null;
  name: string | null;
  displayName: string | null;
  about: string | null;
  website: string | null;
  nip05: string | null;
  /** Pretty display form (e.g. "nostrface.co" for "_@nostrface.co") when verified. */
  nip05Display: string | null;
  nip05Verified: boolean;
  picture: string | null;
}

const profileCache = new Map<string, PublisherLightning | null>();

async function verifyNip05(nip05: string, pubkey: string): Promise<boolean> {
  if (typeof window !== "undefined" && window.location.hostname.endsWith(".onion")) {
    return false;
  }
  const parts = nip05.trim().toLowerCase().split("@");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const [name, domain] = parts;
  if (!/^[a-z0-9._-]+$/i.test(name) || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
    return false;
  }
  try {
    const res = await fetch(
      `https://${domain}/.well-known/nostr.json?name=${encodeURIComponent(name)}`,
      { headers: { Accept: "application/json" } },
    );
    if (!res.ok) return false;
    const data = (await res.json()) as { names?: Record<string, string> };
    return data?.names?.[name]?.toLowerCase() === pubkey.toLowerCase();
  } catch {
    return false;
  }
}

export async function fetchPublisherLightning(
  pubkey: string,
): Promise<PublisherLightning | null> {
  const key = pubkey.toLowerCase();
  if (profileCache.has(key)) return profileCache.get(key) ?? null;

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
  const latest = events
    .filter((e) => e.pubkey.toLowerCase() === key)
    .sort((a, b) => b.created_at - a.created_at)[0];
  if (!latest) {
    profileCache.set(key, null);
    return null;
  }
  try {
    const profile = JSON.parse(latest.content);
    const nip05 = typeof profile.nip05 === "string" ? profile.nip05.trim() : null;
    const nip05Verified = nip05 ? await verifyNip05(nip05, pubkey) : false;
    const nip05Display = nip05
      ? nip05.startsWith("_@")
        ? nip05.slice(2)
        : nip05
      : null;
    const result: PublisherLightning = {
      lud16: typeof profile.lud16 === "string" ? profile.lud16 : null,
      name: typeof profile.name === "string" ? profile.name : null,
      displayName:
        typeof profile.display_name === "string" ? profile.display_name : null,
      about: typeof profile.about === "string" ? profile.about : null,
      website: typeof profile.website === "string" ? profile.website : null,
      nip05,
      nip05Display,
      nip05Verified,
      picture: typeof profile.picture === "string" ? profile.picture : null,
    };
    profileCache.set(key, result);
    return result;
  } catch {
    return null;
  }
}