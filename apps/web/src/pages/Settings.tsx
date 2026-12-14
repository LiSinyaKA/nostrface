/**
 * Settings — OpenWeights v2 Terminal Archive.
 * Sticky left section navigation + panels for Relays (with live latency probe),
 * Nostr Keys (NIP-07 / localStorage nsec), Web-of-Trust follow list, Mute list,
 * Offline Cache, Appearance (3-state System / Light / Dark), and Network/Privacy.
 */
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Monitor,
  Moon,
  Plus,
  Radio,
  RefreshCw,
  Shield,
  Sun,
  Trash2,
  Users,
  VolumeX,
} from "lucide-react";
import {
  deleteLocalKey,
  exportLocalKeyHex,
  hasLocalKey,
  importLocalKey,
  isNip07Available,
  loadOrCreateLocalKey,
  pubkeyViaNip07,
} from "@nostrface/core";
import { nip19 } from "nostr-tools";
import {
  DEFAULT_RELAYS,
  loadFollows,
  loadMutes,
  loadRelays,
  probeRelayLatency,
  saveFollows,
  saveMutes,
  saveRelays,
} from "../lib/store";
import { cacheClear, cacheKeyCount, cacheSizeBytes } from "../lib/cache";
import { useTheme, type ThemePref } from "../lib/theme";
import { Badge, Button, MonoInput, Panel, StatusDot } from "../components/ui";
import { humanSize, toNpub } from "../lib/format";

interface RelayProbeState {
  status: "online" | "connecting" | "offline";
  ms: number | null;
}

export default function Settings() {
  const [relays, setRelays] = useState<string[]>(() => loadRelays());
  const [newRelay, setNewRelay] = useState("");
  const [probes, setProbes] = useState<Record<string, RelayProbeState>>({});

  const [follows, setFollows] = useState<string[]>(() => loadFollows());
  const [newFollow, setNewFollow] = useState("");
  const [followError, setFollowError] = useState<string | null>(null);

  const [mutes, setMutes] = useState<string[]>(() => loadMutes());
  const [newMute, setNewMute] = useState("");
  const [muteError, setMuteError] = useState<string | null>(null);

  const [cacheBytes, setCacheBytes] = useState(() => {
    try {
      return cacheSizeBytes();
    } catch {
      return 0;
    }
  });
  const [cacheCount, setCacheCount] = useState(() => {
    try {
      return cacheKeyCount();
    } catch {
      return 0;
    }
  });
  const refreshCacheStats = () => {
    try {
      setCacheBytes(cacheSizeBytes());
      setCacheCount(cacheKeyCount());
    } catch {
      setCacheBytes(0);
      setCacheCount(0);
    }
  };

  const [nip07, setNip07] = useState(() => isNip07Available());
  const [nip07Pubkey, setNip07Pubkey] = useState<string | null>(null);
  const [localKeyHex, setLocalKeyHex] = useState<string | null>(() => {
    try {
      return hasLocalKey() ? exportLocalKeyHex() : null;
    } catch {
      return null;
    }
  });
  const [localPubkey, setLocalPubkey] = useState<string | null>(() => {
    try {
      return hasLocalKey() ? loadOrCreateLocalKey().pubkey : null;
    } catch {
      return null;
    }
  });
  const [keyVisible, setKeyVisible] = useState(false);
  const [importText, setImportText] = useState("");
  const [keyMessage, setKeyMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const { pref: themePref, system: systemTheme, setPref: setThemePref } = useTheme();

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      if (!isNip07Available()) return;
      setNip07(true);
      if (!nip07Pubkey && !cancelled) {
        try {
          setNip07Pubkey(await pubkeyViaNip07());
        } catch {
          /* user hasn't granted yet */
        }
      }
    };
    check();
    const t = setInterval(check, 2000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [nip07Pubkey]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const initial: Record<string, RelayProbeState> = {};
      for (const r of relays) initial[r] = { status: "connecting", ms: null };
      if (!cancelled) setProbes((p) => ({ ...p, ...initial }));
      await Promise.all(
        relays.map(async (r) => {
          const res = await probeRelayLatency(r);
          if (cancelled) return;
          setProbes((p) => ({
            ...p,
            [r]: { status: res.ok ? "online" : "offline", ms: res.ms },
          }));
        }),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [relays]);

  const connectedCount = relays.filter((r) => probes[r]?.status === "online").length;

  const addRelay = () => {
    const url = newRelay.trim();
    if (!/^wss?:\/\/\S+$/i.test(url)) return;
    if (relays.includes(url)) {
      setNewRelay("");
      return;
    }
    const next = [...relays, url];
    setRelays(next);
    saveRelays(next);
    setNewRelay("");
  };
  const removeRelay = (url: string) => {
    const next = relays.filter((r) => r !== url);
    setRelays(next);
    saveRelays(next);
  };
  const resetRelays = () => {
    setRelays([...DEFAULT_RELAYS]);
    saveRelays(DEFAULT_RELAYS);
  };

  const decodePubkey = (raw: string): string => {
    if (raw.startsWith("npub1")) {
      const decoded = nip19.decode(raw);
      if (decoded.type !== "npub") throw new Error("not an npub");
      return decoded.data as string;
    }
    if (/^[0-9a-f]{64}$/i.test(raw)) return raw.toLowerCase();
    throw new Error("expected npub1… or 64-hex pubkey");
  };

  const addFollow = () => {
    setFollowError(null);
    try {
      const pubkey = decodePubkey(newFollow.trim());
      if (follows.includes(pubkey)) {
        setFollowError("already in follow list");
        return;
      }
      const next = [...follows, pubkey];
      setFollows(next);
      saveFollows(next);
      setNewFollow("");
    } catch (err) {
      setFollowError(err instanceof Error ? err.message : String(err));
    }
  };
  const removeFollow = (pubkey: string) => {
    const next = follows.filter((f) => f !== pubkey);
    setFollows(next);
    saveFollows(next);
  };

  const addMute = () => {
    setMuteError(null);
    try {
      const pubkey = decodePubkey(newMute.trim());
      if (mutes.includes(pubkey)) {
        setMuteError("already in mute list");
        return;
      }
      const next = [...mutes, pubkey];
      setMutes(next);
      saveMutes(next);
      setNewMute("");
    } catch (err) {
      setMuteError(err instanceof Error ? err.message : String(err));
    }
  };
  const removeMute = (pubkey: string) => {
    const next = mutes.filter((m) => m !== pubkey);
    setMutes(next);
    saveMutes(next);
  };

  const doImport = () => {
    setKeyMessage(null);
    try {
      const hex = importLocalKey(importText);
      setLocalKeyHex(hex);
      setLocalPubkey(loadOrCreateLocalKey().pubkey);
      setImportText("");
      setKeyMessage("key imported into localStorage");
    } catch (err) {
      setKeyMessage(err instanceof Error ? err.message : String(err));
    }
  };
  const doDelete = () => {
    deleteLocalKey();
    setLocalKeyHex(null);
    setLocalPubkey(null);
    setKeyVisible(false);
    setKeyMessage("local key deleted — a new one will be generated on next publish");
  };
  const doRotate = () => {
    deleteLocalKey();
    const { pubkey } = loadOrCreateLocalKey();
    setLocalKeyHex(exportLocalKeyHex());
    setLocalPubkey(pubkey);
    setKeyMessage("new local key generated");
  };

  const copyText = async (id: string, v: string) => {
    try {
      await navigator.clipboard.writeText(v);
      setCopied(id);
      setTimeout(() => setCopied((cur) => (cur === id ? null : cur)), 1500);
    } catch {
      /* denied */
    }
  };

  const activePubkey = nip07Pubkey ?? localPubkey;
  const activeNpub = activePubkey ? toNpub(activePubkey) : null;

  const sections = [
    { id: "relays", label: "Relays", badge: String(relays.length).padStart(2, "0") },
    { id: "keys", label: "Keys", badge: nip07 ? "NIP-07" : localKeyHex ? "LOCAL" : "NONE" },
    { id: "wot", label: "Web-of-Trust", badge: String(follows.length).padStart(2, "0") },
    { id: "mutes", label: "Mute list", badge: String(mutes.length).padStart(2, "0") },
    { id: "cache", label: "Cache", badge: humanSize(cacheBytes) },
    { id: "appearance", label: "Appearance", badge: themePref.toUpperCase() },
    { id: "privacy", label: "Network / Privacy", badge: "LOCAL" },
  ];

  const themeOptions: { value: ThemePref; label: string; desc: string; icon: typeof Sun }[] = [
    {
      value: "system",
      label: `System (Currently ${systemTheme})`,
      desc: "Follows your OS appearance automatically.",
      icon: Monitor,
    },
    {
      value: "dark",
      label: "Dark — Terminal",
      desc: "Near-black #07090b canvas with neon green accents.",
      icon: Moon,
    },
    {
      value: "light",
      label: "Light — Paper Archive",
      desc: "Warm #f6f7f4 paper canvas with deep green accents.",
      icon: Sun,
    },
  ];

  return (
    <main className="mx-auto max-w-[1440px] px-4 sm:px-6 py-5 sm:py-6 space-y-5 overflow-x-clip">
      {/* Header */}
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div className="space-y-1 min-w-0">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-primary">
            // NODE CONFIGURATION &amp; IDENTITY
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
            Settings
          </h1>
        </div>
        <div className="font-mono text-[11px] sm:text-xs text-ink-faint">
          STORAGE: LOCAL-ONLY · NIP-07:{" "}
          <span className={nip07 ? "text-ok font-semibold" : "text-ink-dim"}>
            {nip07 ? "ACTIVE" : "INACTIVE"}
          </span>
        </div>
      </div>

      {/* 2-Col layout: compact horizontal pills on mobile, sticky left nav on desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] gap-5 items-start">
        <aside className="min-w-0 lg:sticky lg:top-20" aria-label="Settings sections">
          <Panel className="p-2">
            <div className="hidden lg:block px-2.5 py-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-ink-faint border-b border-edge mb-1">
              Sections
            </div>
            <nav className="flex lg:flex-col gap-1 lg:gap-0.5 overflow-x-auto lg:overflow-visible pb-0.5 lg:pb-0">
              {sections.map((sec) => (
                <a
                  key={sec.id}
                  href={`#${sec.id}`}
                  className="shrink-0 lg:shrink flex items-center justify-between gap-2 rounded border border-edge lg:border-transparent bg-panel-subtle lg:bg-transparent px-2.5 py-1.5 lg:py-2 font-mono text-xs text-ink-dim hover:bg-panel-elevated hover:text-primary transition-colors whitespace-nowrap"
                >
                  <span>{sec.label}</span>
                  <span className="text-[10px] text-ink-faint">{sec.badge}</span>
                </a>
              ))}
            </nav>
          </Panel>
        </aside>

        <div className="space-y-5 min-w-0">
          {/* Relays */}
          <section id="relays" className="scroll-mt-20 min-w-0">
            <Panel className="p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-ink flex items-center gap-2">
                    <Radio className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                    Relays
                  </h2>
                  <p className="font-mono text-xs text-ink-dim mt-0.5">
                    Nostr relay pool for kind-2003 artifacts, comments, and kind-2005 scrape telemetry.
                  </p>
                </div>
                <Badge tone={connectedCount > 0 ? "verified" : "danger"}>
                  {connectedCount}/{relays.length} Connected
                </Badge>
              </div>

              {/* Mobile card layout (< sm) — zero horizontal overflow */}
              <ul className="sm:hidden divide-y divide-edge/70 rounded border border-edge bg-panel-subtle font-mono text-xs">
                {relays.map((r) => {
                  const probe = probes[r] ?? { status: "connecting", ms: null };
                  return (
                    <li key={r} className="p-3 space-y-2">
                      <div className="text-ink break-all text-[11px]">{r}</div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2">
                          <StatusDot state={probe.status} />
                          <span
                            className={
                              probe.status === "online"
                                ? "text-ok"
                                : probe.status === "offline"
                                  ? "text-danger"
                                  : "text-warn"
                            }
                          >
                            {probe.status === "online"
                              ? `connected${probe.ms ? ` · ${probe.ms}ms` : ""}`
                              : probe.status}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => removeRelay(r)}
                          className="font-mono text-[10px] uppercase tracking-wider text-ink-faint hover:text-danger cursor-pointer"
                          aria-label={`Remove ${r}`}
                        >
                          Remove
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {/* Desktop table layout (>= sm) */}
              <div tabIndex={0} role="region" aria-label="Configured relays" className="hidden sm:block table-wrapper rounded border border-edge">
                <table className="w-full text-left border-collapse font-mono text-xs">
                  <thead>
                    <tr className="border-b border-edge bg-panel-subtle text-[10px] uppercase tracking-widest text-ink-faint">
                      <th scope="col" className="py-2 px-3">Relay URL</th>
                      <th scope="col" className="py-2 px-3">Status</th>
                      <th scope="col" className="py-2 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-edge/70">
                    {relays.map((r) => {
                      const probe = probes[r] ?? { status: "connecting", ms: null };
                      return (
                        <tr key={r} className="hover:bg-panel-elevated/50">
                          <td className="py-2.5 px-3 text-ink break-all">{r}</td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center gap-2">
                              <StatusDot state={probe.status} />
                              <span
                                className={
                                  probe.status === "online"
                                    ? "text-ok"
                                    : probe.status === "offline"
                                      ? "text-danger"
                                      : "text-warn"
                                }
                              >
                                {probe.status === "online"
                                  ? `connected${probe.ms ? ` · ${probe.ms}ms` : ""}`
                                  : probe.status}
                              </span>
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => removeRelay(r)}
                              className="font-mono text-[10px] uppercase tracking-wider text-ink-faint hover:text-danger cursor-pointer"
                              aria-label={`Remove ${r}`}
                            >
                              Remove
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <MonoInput
                  value={newRelay}
                  onChange={(e) => setNewRelay(e.target.value)}
                  placeholder="wss://relay.example.com"
                  onKeyDown={(e) => e.key === "Enter" && addRelay()}
                  aria-label="New relay WebSocket URL"
                  className="min-w-0 flex-1"
                />
                <div className="flex gap-2 shrink-0">
                  <Button onClick={addRelay} disabled={!/^wss?:\/\/\S+$/i.test(newRelay.trim())} className="flex-1 sm:flex-none">
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Add Relay
                  </Button>
                  <Button variant="secondary" onClick={resetRelays}>
                    Reset
                  </Button>
                </div>
              </div>
              <p className="font-mono text-[11px] text-ink-faint break-all">
                Default: {DEFAULT_RELAYS.join(", ")}. Stored in this browser only.
              </p>
            </Panel>
          </section>

          {/* Keys */}
          <section id="keys" className="scroll-mt-20 min-w-0">
            <Panel className="p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-ink flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                    Keys
                  </h2>
                  <p className="font-mono text-xs text-ink-dim mt-0.5">
                    Cryptographic identity for signing kind-2003 publishes, comments, and reports.
                  </p>
                </div>
                <Badge tone={nip07 ? "verified" : "info"}>
                  {nip07 ? "NIP-07 Detected" : "NIP-07 Not Detected"}
                </Badge>
              </div>

              {activeNpub && (
                <div className="space-y-1">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                    Active Public Key (npub)
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <MonoInput readOnly value={activeNpub} className="min-w-0 flex-1 text-xs" aria-label="Active npub" />
                    <Button variant="secondary" onClick={() => copyText("npub", activeNpub)} className="shrink-0">
                      {copied === "npub" ? <Check className="w-3.5 h-3.5 text-ok" /> : <Copy className="w-3.5 h-3.5" />}
                      {copied === "npub" ? "Copied" : "Copy"}
                    </Button>
                  </div>
                </div>
              )}

              <div className="rounded border border-warn/40 bg-warn-tint px-3.5 py-2.5 flex items-start gap-2.5 font-mono text-[11px] text-warn">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="min-w-0 break-words">
                  Local nsec keys never leave your client, but sit in localStorage. Prefer a NIP-07 browser signer and back up your key.
                </span>
              </div>

              {localKeyHex ? (
                <div className="space-y-2.5">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                    Local Secret Key (64-hex)
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <MonoInput
                      readOnly
                      type={keyVisible ? "text" : "password"}
                      value={localKeyHex}
                      className="min-w-0 flex-1 text-xs"
                      aria-label="Local nsec hex"
                    />
                    <div className="flex gap-2 shrink-0">
                      <Button variant="secondary" size="sm" onClick={() => setKeyVisible((v) => !v)} className="flex-1 sm:flex-none">
                        {keyVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        {keyVisible ? "Hide" : "Show"}
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => copyText("nsec", localKeyHex)} className="flex-1 sm:flex-none">
                        {copied === "nsec" ? <Check className="w-3.5 h-3.5 text-ok" /> : <Copy className="w-3.5 h-3.5" />}
                        {copied === "nsec" ? "Copied" : "Copy"}
                      </Button>
                    </div>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    <Button variant="danger" size="sm" onClick={doDelete}>
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Delete Key
                    </Button>
                    <Button variant="secondary" size="sm" onClick={doRotate}>
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      Rotate / Generate New
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="font-mono text-xs text-ink-faint">
                  No local key stored yet — one is generated automatically if you publish without NIP-07.
                </p>
              )}

              <div className="space-y-1.5 border-t border-edge pt-3.5">
                <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                  Import Private Key (64-char hex)
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <MonoInput
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder="64 hex chars…"
                    className="min-w-0 flex-1 text-xs"
                  />
                  <Button
                    variant="secondary"
                    onClick={doImport}
                    disabled={importText.trim().length === 0}
                    className="shrink-0"
                  >
                    Import Key
                  </Button>
                </div>
                {keyMessage && <p className="font-mono text-xs text-primary break-words">{keyMessage}</p>}
              </div>
            </Panel>
          </section>

          {/* Web-of-Trust */}
          <section id="wot" className="scroll-mt-20 min-w-0">
            <Panel className="p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="font-display text-base font-bold text-ink flex items-center gap-2">
                    <Users className="w-4 h-4 text-primary" aria-hidden="true" />
                    Web-of-Trust
                  </h2>
                  <p className="font-mono text-xs text-ink-dim mt-0.5">
                    Followed pubkeys are marked Verified in discovery and their kind-2005 tracker scrapes count as Trusted swarm health.
                  </p>
                </div>
                <Badge tone="verified">{follows.length} Followed</Badge>
              </div>

              {follows.length === 0 ? (
                <p className="font-mono text-xs text-ink-faint">
                  No followed pubkeys yet — add a trusted publisher or swarm scraper npub below.
                </p>
              ) : (
                <ul className="divide-y divide-edge/70 rounded border border-edge bg-panel-subtle px-3.5 font-mono text-xs">
                  {follows.map((f) => (
                    <li key={f} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-ink truncate" title={toNpub(f)}>
                          {toNpub(f)}
                        </div>
                        <div className="text-[10px] text-ink-faint truncate">{f}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeFollow(f)}
                        className="text-[10px] uppercase tracking-wider text-ink-faint hover:text-danger shrink-0 cursor-pointer"
                      >
                        Unfollow
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <MonoInput
                  value={newFollow}
                  onChange={(e) => setNewFollow(e.target.value)}
                  placeholder="npub1… or 64-hex pubkey"
                  onKeyDown={(e) => e.key === "Enter" && addFollow()}
                  className="min-w-0 flex-1"
                />
                <Button onClick={addFollow} disabled={!newFollow.trim()} className="shrink-0">
                  Follow
                </Button>
              </div>
              {followError && <p className="font-mono text-xs text-danger">{followError}</p>}
            </Panel>
          </section>

          {/* Mute list */}
          <section id="mutes" className="scroll-mt-20 min-w-0">
            <Panel className="p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="font-display text-base font-bold text-ink flex items-center gap-2">
                    <VolumeX className="w-4 h-4 text-danger" aria-hidden="true" />
                    Mute list
                  </h2>
                  <p className="font-mono text-xs text-ink-dim mt-0.5">
                    Pubkeys hidden locally from Discover, Search, and Swarm.
                  </p>
                </div>
                <Badge tone="info">{mutes.length} Muted</Badge>
              </div>

              {mutes.length === 0 ? (
                <p className="font-mono text-xs text-ink-faint">No muted pubkeys.</p>
              ) : (
                <ul className="divide-y divide-edge/70 rounded border border-edge bg-panel-subtle px-3.5 font-mono text-xs">
                  {mutes.map((m) => (
                    <li key={m} className="py-2.5 flex items-center justify-between gap-3">
                      <span className="text-ink truncate" title={m}>
                        {toNpub(m)}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeMute(m)}
                        className="text-[10px] uppercase tracking-wider text-ink-faint hover:text-primary shrink-0 cursor-pointer"
                      >
                        Unmute
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <MonoInput
                  value={newMute}
                  onChange={(e) => setNewMute(e.target.value)}
                  placeholder="npub1… or 64-hex pubkey"
                  onKeyDown={(e) => e.key === "Enter" && addMute()}
                  className="min-w-0 flex-1"
                />
                <Button variant="secondary" onClick={addMute} disabled={!newMute.trim()} className="shrink-0">
                  Mute
                </Button>
              </div>
              {muteError && <p className="font-mono text-xs text-danger">{muteError}</p>}
            </Panel>
          </section>

          {/* Offline Cache */}
          <section id="cache" className="scroll-mt-20 min-w-0">
            <Panel className="p-4 sm:p-5 space-y-4">
              <div>
                <h2 className="font-display text-base font-bold text-ink flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-primary" aria-hidden="true" />
                  Cache
                </h2>
                <p className="font-mono text-xs text-ink-dim mt-0.5">
                  Local offline-first event cache in localStorage (TTL 30m, stale-while-revalidate, signatures re-verified on read).
                </p>
              </div>
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div className="flex items-center gap-6">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                      Size Used
                    </div>
                    <div className="font-display text-2xl font-bold text-primary mt-0.5">
                      {humanSize(cacheBytes)}
                    </div>
                  </div>
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                      Cached Buckets
                    </div>
                    <div className="font-display text-2xl font-bold text-ink mt-0.5">
                      {cacheCount}
                    </div>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={refreshCacheStats}>
                    Refresh
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      cacheClear();
                      refreshCacheStats();
                    }}
                  >
                    Clear Cache
                  </Button>
                </div>
              </div>
            </Panel>
          </section>

          {/* Appearance (3-state: System / Dark / Light) */}
          <section id="appearance" className="scroll-mt-20 min-w-0">
            <Panel className="p-4 sm:p-5 space-y-4">
              <div>
                <h2 className="font-display text-base font-bold text-ink flex items-center gap-2">
                  <Sun className="w-4 h-4 text-primary" aria-hidden="true" />
                  Appearance
                </h2>
                <p className="font-mono text-xs text-ink-dim mt-0.5">
                  Choose a persistent color scheme or follow your operating system preference.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3" role="radiogroup" aria-label="Color scheme">
                {themeOptions.map((opt) => {
                  const Icon = opt.icon;
                  const active = themePref === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setThemePref(opt.value)}
                      className={`text-left rounded border p-3.5 space-y-1.5 transition-colors cursor-pointer ${
                        active
                          ? "border-primary bg-primary-tint"
                          : "border-edge bg-panel-subtle hover:border-edge-strong"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <Icon
                          className={`w-4 h-4 ${active ? "text-primary" : "text-ink-dim"}`}
                          aria-hidden="true"
                        />
                        {active && <Badge tone="verified">Active</Badge>}
                      </div>
                      <div className="font-mono text-xs font-semibold text-ink">{opt.label}</div>
                      <div className="font-mono text-[11px] text-ink-faint">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
            </Panel>
          </section>

          {/* Network / Privacy */}
          <section id="privacy" className="scroll-mt-20 min-w-0">
            <Panel className="p-4 sm:p-5 space-y-3">
              <div>
                <h2 className="font-display text-base font-bold text-ink flex items-center gap-2">
                  <Shield className="w-4 h-4 text-ok shrink-0" aria-hidden="true" />
                  Network / Privacy
                </h2>
                <p className="font-mono text-xs text-ink-dim mt-0.5">
                  Self-hosted assets, zero external CDNs, zero telemetry.
                </p>
              </div>
              <div className="space-y-2 font-mono text-xs">
                <div className="flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-2.5 rounded border border-edge bg-panel-subtle px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="text-ink font-semibold">Zero Telemetry &amp; Self-Hosted Fonts</div>
                    <div className="text-[11px] text-ink-faint break-words">
                      The web client talks only to your configured Nostr relays — no analytics, no Google Fonts CDN.
                    </div>
                  </div>
                  <Badge tone="verified" className="shrink-0">ENFORCED</Badge>
                </div>
                <div className="flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-2.5 rounded border border-edge bg-panel-subtle px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="text-ink font-semibold">Tor / .onion Relay Support</div>
                    <div className="text-[11px] text-ink-faint break-words">
                      Add <code className="text-ink">ws://….onion</code> relays in Tor Browser or via a local SOCKS5 proxy.
                    </div>
                  </div>
                  <Badge tone="info" className="shrink-0">SOCKS5</Badge>
                </div>
              </div>
            </Panel>
          </section>
        </div>
      </div>
    </main>
  );
}
