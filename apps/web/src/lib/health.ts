/**
 * Swarm health resolution for the web UI.
 *
 * Sources, strongest first:
 *  1. "trusted": the newest kind-2005 tracker-scrape report signed by a pubkey
 *     the trust classifier rates "verified" (i.e. in the local follow list).
 *  2. "claimed": the newest scrape report from anyone else, or the publisher's
 *     own `seeders`/`leechers` tags on the kind-2003 event. Shown, but marked
 *     as claimed: nobody you trust vouched for the numbers.
 *  3. "none": no data at all.
 */
import type { Event } from "nostr-tools";
import {
  classifyHealth,
  classifyTrust,
  latestSwarmHealth,
  parseSwarmHealthEvent,
  swarmStatsFor,
  type HealthClass,
  type ParsedModelEvent,
  type ParsedSwarmHealth,
} from "@openweights/core";

export type HealthSource = "trusted" | "claimed" | "none";

export interface ModelHealth {
  source: HealthSource;
  health: HealthClass | null;
  seeders: number;
  leechers: number;
  completed: number | null;
  /** unix seconds of the scrape report, when the source is a report */
  scrapedAt: number | null;
  /** pubkey that signed the report (or the publisher, for self-reported tags) */
  reporter: string | null;
  /** trackers that answered the scrape */
  trackers: string[];
}

export const NO_HEALTH: ModelHealth = {
  source: "none",
  health: null,
  seeders: 0,
  leechers: 0,
  completed: null,
  scrapedAt: null,
  reporter: null,
  trackers: [],
};

export interface HealthIndex {
  trusted: Map<string, ParsedSwarmHealth>;
  claimed: Map<string, ParsedSwarmHealth>;
  /** number of valid scrape reports seen (any reporter) */
  reports: number;
}

/** Split raw kind-2005 events into trusted / claimed latest-per-infohash maps. */
export function buildHealthIndex(events: Event[], follows: Iterable<string>): HealthIndex {
  const followSet = new Set(follows);
  const trustedPubkeys = new Set<string>();
  let reports = 0;
  for (const ev of events) {
    const p = parseSwarmHealthEvent(ev);
    if (!p) continue;
    reports += 1;
    if (trustedPubkeys.has(p.pubkey)) continue;
    const t = classifyTrust({ event: ev, followed: followSet.has(p.pubkey) });
    if (t.level === "verified") trustedPubkeys.add(p.pubkey);
  }
  const trusted = latestSwarmHealth(events, { trustedPubkeys });
  // newest report per hash from everyone NOT trusted
  const claimed = latestSwarmHealth(events.filter((e) => !trustedPubkeys.has(e.pubkey)));
  return { trusted, claimed, reports };
}

export const EMPTY_HEALTH_INDEX: HealthIndex = {
  trusted: new Map(),
  claimed: new Map(),
  reports: 0,
};

function fromReport(source: HealthSource, p: ParsedSwarmHealth): ModelHealth {
  return {
    source,
    health: p.health,
    seeders: p.seeders,
    leechers: p.leechers,
    completed: p.completed,
    scrapedAt: p.scrapedAt,
    reporter: p.pubkey,
    trackers: p.trackers,
  };
}

export function resolveHealth(m: ParsedModelEvent, idx: HealthIndex): ModelHealth {
  const key = m.infoHashHex.toLowerCase();
  const trusted = idx.trusted.get(key);
  if (trusted) return fromReport("trusted", trusted);
  const claimed = idx.claimed.get(key);
  if (claimed) return fromReport("claimed", claimed);
  const self = swarmStatsFor(m.event);
  if (self) {
    return {
      source: "claimed",
      health: classifyHealth(self.seeders),
      seeders: self.seeders,
      leechers: self.leechers,
      completed: null,
      scrapedAt: null,
      reporter: m.event.pubkey,
      trackers: [],
    };
  }
  return NO_HEALTH;
}

/** "immortal" | "vulnerable" | "endangered" | "unknown" */
export type HealthBucket = HealthClass | "unknown";
export function healthBucket(h: ModelHealth): HealthBucket {
  return h.health ?? "unknown";
}
