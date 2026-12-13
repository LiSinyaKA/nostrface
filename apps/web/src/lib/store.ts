/**
 * Persisted client settings (localStorage): relay pool + web-of-trust follow
 * list. All persistence is local-only — no telemetry, no remote state
 * (PRD §5.2 Settings, §8 privacy).
 */

const RELAYS_KEY = "openweights:relays";
const FOLLOWS_KEY = "openweights:follows";
const MUTES_KEY = "openweights:mutes";

export const ONION_HOSTNAME =
  "nostrfacer765mwwdv5rktad4zxdbs33x3d2bbnxpkd4juk4f6v5ityd.onion";
export const ONION_URL = `http://${ONION_HOSTNAME}`;
export const ONION_RELAY_URL = `ws://${ONION_HOSTNAME}/relay`;
export const ONION_RELAY2_URL =
  "ws://nfrelayts5ygocgfl3ndw7xehmh2mvpnqab7v4pfvtkssn7dyr4ptcqd.onion";

function isOnionOrigin(): boolean {
  return typeof window !== "undefined" && window.location.hostname.endsWith(".onion");
}

export const DEFAULT_RELAYS: string[] = isOnionOrigin()
  ? [`ws://${window.location.host}/relay`, ONION_RELAY2_URL]
  : import.meta.env.DEV
    ? ["ws://127.0.0.1:7777"]
    : ["wss://relay.nostrface.co", "wss://relay2.nostrface.co"];

/** Default Web-of-Trust follow list: NostrFace's primary swarm scraper/importer
 *  pubkey so fresh visitors see Trusted swarm health on first load (users can
 *  unfollow or replace it anytime in Settings). */
export const DEFAULT_FOLLOWS = import.meta.env.DEV
  ? []
  : ["abab7fb1838a7aa61cedb1398107651aba219b79c5835eb0c70b58a676d46742"];

function ls(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadRelays(): string[] {
  const raw = ls()?.getItem(RELAYS_KEY);
  if (!raw) return [...DEFAULT_RELAYS];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((u) => typeof u === "string")) {
      return parsed.length > 0 ? parsed : [...DEFAULT_RELAYS];
    }
  } catch {
    /* corrupted → default */
  }
  return [...DEFAULT_RELAYS];
}

export const RELAYS_CHANGED_EVENT = "ow:relays-changed";

export function saveRelays(relays: string[]): void {
  ls()?.setItem(RELAYS_KEY, JSON.stringify(relays));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(RELAYS_CHANGED_EVENT));
  }
}

export function loadFollows(): string[] {
  const raw = ls()?.getItem(FOLLOWS_KEY);
  if (raw === null || raw === undefined) return [...DEFAULT_FOLLOWS];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((p) => typeof p === "string");
  } catch {
    /* corrupted → default */
  }
  return [...DEFAULT_FOLLOWS];
}

export function saveFollows(follows: string[]): void {
  ls()?.setItem(FOLLOWS_KEY, JSON.stringify(follows));
}

export function loadMutes(): string[] {
  const raw = ls()?.getItem(MUTES_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((p) => typeof p === "string");
  } catch {
    /* corrupted → empty */
  }
  return [];
}

export function saveMutes(mutes: string[]): void {
  ls()?.setItem(MUTES_KEY, JSON.stringify(mutes));
}

/** Probe relay WS reachability + round-trip open latency in ms. */
export function probeRelayLatency(
  url: string,
  timeoutMs = 3000,
): Promise<{ ok: boolean; ms: number | null }> {
  return new Promise((resolve) => {
    const start = performance.now();
    try {
      const ws = new WebSocket(url);
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        resolve({ ok: false, ms: null });
      }, timeoutMs);
      ws.onopen = () => {
        clearTimeout(timer);
        const ms = Math.max(1, Math.round(performance.now() - start));
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        resolve({ ok: true, ms });
      };
      ws.onerror = () => {
        clearTimeout(timer);
        resolve({ ok: false, ms: null });
      };
    } catch {
      resolve({ ok: false, ms: null });
    }
  });
}

/** Is the browser relay WS reachable? Quick probe used by Settings status dots. */
export async function probeRelay(url: string, timeoutMs = 3000): Promise<boolean> {
  return (await probeRelayLatency(url, timeoutMs)).ok;
}