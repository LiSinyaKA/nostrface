/**
 * Color-scheme management following modern-web-guidance (dark-mode + dark-mode-toggle):
 * - Three-state data model: "system" (no stored value, meta="light dark"), "light", "dark".
 * - Override is reflected in <meta name="color-scheme">, which CSS maps onto :root color-scheme.
 * - Quick 2-state toggle (TopNavBar) flips to the opposite of the currently rendered scheme,
 *   removing the stored override when that returns to the current system preference.
 * - Stored overrides are never retroactively deleted when the OS preference changes.
 * - Cross-tab sync via window's "storage" event; in-tab sync via a custom event.
 */
import { useCallback, useEffect, useState } from "react";

export type ThemePref = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "color-scheme";
const SYNC_EVENT = "ow:theme-change";

function isOnionHost(): boolean {
  return typeof location !== "undefined" && location.hostname.toLowerCase().endsWith(".onion");
}

function getSystemScheme(): ResolvedTheme {
  if (isOnionHost()) return "dark";
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "dark";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function readStoredTheme(): ThemePref {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (raw === "light" || raw === "dark") return raw;
  } catch {
    /* storage blocked */
  }
  return "system";
}

function applyMeta(pref: ThemePref): void {
  if (typeof document === "undefined") return;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "color-scheme";
    document.head.appendChild(meta);
  }
  meta.content = pref === "system" ? (isOnionHost() ? "dark" : "light dark") : pref;
}

export function setThemePref(pref: ThemePref): void {
  try {
    if (pref === "system") {
      globalThis.localStorage?.removeItem(STORAGE_KEY);
    } else {
      globalThis.localStorage?.setItem(STORAGE_KEY, pref);
    }
  } catch {
    /* still apply even when storage is blocked */
  }
  applyMeta(pref);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: pref }));
  }
}

export function useTheme(): {
  pref: ThemePref;
  system: ResolvedTheme;
  resolved: ResolvedTheme;
  setPref: (pref: ThemePref) => void;
  toggleQuick: () => void;
} {
  const [pref, setPrefState] = useState<ThemePref>(() => readStoredTheme());
  const [system, setSystem] = useState<ResolvedTheme>(() => getSystemScheme());

  useEffect(() => {
    applyMeta(pref);
  }, [pref]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onMq = (e: MediaQueryListEvent) => {
      setSystem(e.matches ? "dark" : "light");
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === STORAGE_KEY) {
        const next = readStoredTheme();
        setPrefState(next);
        applyMeta(next);
      }
    };
    const onSync = (e: Event) => {
      const next = (e as CustomEvent<ThemePref>).detail;
      if (next === "system" || next === "light" || next === "dark") {
        setPrefState(next);
      }
    };
    mq.addEventListener("change", onMq);
    window.addEventListener("storage", onStorage);
    window.addEventListener(SYNC_EVENT, onSync);
    return () => {
      mq.removeEventListener("change", onMq);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(SYNC_EVENT, onSync);
    };
  }, []);

  const resolved: ResolvedTheme = pref === "system" ? system : pref;

  const setPref = useCallback((next: ThemePref) => {
    setPrefState(next);
    setThemePref(next);
  }, []);

  const toggleQuick = useCallback(() => {
    const curSystem = getSystemScheme();
    const curPref = readStoredTheme();
    const curRendered: ResolvedTheme = curPref === "system" ? curSystem : curPref;
    const target: ResolvedTheme = curRendered === "dark" ? "light" : "dark";
    const nextPref: ThemePref = target === curSystem ? "system" : target;
    setPrefState(nextPref);
    setThemePref(nextPref);
  }, []);

  return { pref, system, resolved, setPref, toggleQuick };
}
