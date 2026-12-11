/**
 * Persisted client settings (localStorage): relay pool + web-of-trust follow
 * list. All persistence is local-only — no telemetry, no remote state
 * (PRD §5.2 Settings, §8 privacy).
 */

const RELAYS_KEY = "openweights:relays";
const FOLLOWS_KEY = "openweights:follows";
const MUTES_KEY = "openweights:mutes";

export const DEFAULT_RELAYS = ["ws://127.0.0.1:7777"];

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

export function saveRelays(relays: string[]): void {
  ls()?.setItem(RELAYS_KEY, JSON.stringify(relays));
}

export function loadFollows(): string[] {
  const raw = ls()?.getItem(FOLLOWS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((p) => typeof p === "string");
  } catch {
    /* corrupted → empty */
  }
  return [];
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

/** Is the browser relay WS reachable? Quick probe used by Settings status dots. */
export function probeRelay(url: string, timeoutMs = 3000): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const ws = new WebSocket(url);
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        resolve(false);
      }, timeoutMs);
      ws.onopen = () => {
        clearTimeout(timer);
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        resolve(true);
      };
      ws.onerror = () => {
        clearTimeout(timer);
        resolve(false);
      };
    } catch {
      resolve(false);
    }
  });
}