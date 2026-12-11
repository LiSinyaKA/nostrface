/**
 * Settings (PRD §5.2): relay pool management (persisted), nostr key
 * import/export/delete, web-of-trust follow list (npub/hex), privacy
 * (no telemetry — nothing is ever sent anywhere but the relays you configure).
 */
import { useEffect, useState } from "react";
import {
  deleteLocalKey,
  exportLocalKeyHex,
  hasLocalKey,
  importLocalKey,
  isNip07Available,
  loadOrCreateLocalKey,
  pubkeyViaNip07,
} from "@openweights/core";
import { nip19 } from "nostr-tools";
import {
  DEFAULT_RELAYS,
  loadFollows,
  loadMutes,
  loadRelays,
  probeRelay,
  saveFollows,
  saveMutes,
  saveRelays,
} from "../lib/store";
import { cacheClear, cacheKeyCount, cacheSizeBytes } from "../lib/cache";
import { Badge, Button, Card, MonoInput, StatusDot } from "../components/ui";
import { humanSize, truncPubkey } from "../lib/format";

type RelayProbe = "online" | "connecting" | "offline";

export default function Settings() {
  const [relays, setRelays] = useState<string[]>(() => loadRelays());
  const [newRelay, setNewRelay] = useState("");
  const [probes, setProbes] = useState<Record<string, RelayProbe>>({});

  const [follows, setFollows] = useState<string[]>(() => loadFollows());
  const [newFollow, setNewFollow] = useState("");
  const [followError, setFollowError] = useState<string | null>(null);

  const [mutes, setMutes] = useState<string[]>(() => loadMutes());
  const [newMute, setNewMute] = useState("");
  const [muteError, setMuteError] = useState<string | null>(null);

  const [cacheBytes, setCacheBytes] = useState(() => cacheSizeBytes());
  const [cacheCount, setCacheCount] = useState(() => cacheKeyCount());
  const refreshCacheStats = () => {
    setCacheBytes(cacheSizeBytes());
    setCacheCount(cacheKeyCount());
  };

  const [nip07, setNip07] = useState(false);
  const [nip07Pubkey, setNip07Pubkey] = useState<string | null>(null);
  const [localKeyHex, setLocalKeyHex] = useState<string | null>(() =>
    hasLocalKey() ? exportLocalKeyHex() : null,
  );
  const [keyVisible, setKeyVisible] = useState(false);
  const [importText, setImportText] = useState("");
  const [keyMessage, setKeyMessage] = useState<string | null>(null);

  useEffect(() => {
    // NIP-07 providers inject asynchronously.
    let cancelled = false;
    const t = setInterval(async () => {
      if (!isNip07Available()) return;
      setNip07(true);
      if (!nip07Pubkey && !cancelled) {
        try {
          setNip07Pubkey(await pubkeyViaNip07());
        } catch {
          /* user hasn't granted yet */
        }
      }
    }, 1500);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [nip07Pubkey]);

  // Probe configured relays for status dots.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next: Record<string, RelayProbe> = {};
      for (const r of relays) next[r] = "connecting";
      if (!cancelled) setProbes((p) => ({ ...p, ...next }));
      for (const r of relays) {
        const ok = await probeRelay(r);
        if (cancelled) return;
        setProbes((p) => ({ ...p, [r]: ok ? "online" : "offline" }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [relays]);

  const addRelay = () => {
    const url = newRelay.trim();
    if (!/^wss?:\/\/\S+$/i.test(url)) return;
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

  const addFollow = () => {
    const raw = newFollow.trim();
    setFollowError(null);
    try {
      let pubkey: string | null = null;
      if (raw.startsWith("npub1")) {
        const decoded = nip19.decode(raw);
        if (decoded.type !== "npub") throw new Error("not an npub");
        pubkey = decoded.data as string;
      } else if (/^[0-9a-f]{64}$/i.test(raw)) {
        pubkey = raw.toLowerCase();
      } else {
        throw new Error("expected npub1... or 64-hex pubkey");
      }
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
    const raw = newMute.trim();
    setMuteError(null);
    try {
      let pubkey: string | null = null;
      if (raw.startsWith("npub1")) {
        const decoded = nip19.decode(raw);
        if (decoded.type !== "npub") throw new Error("not an npub");
        pubkey = decoded.data as string;
      } else if (/^[0-9a-f]{64}$/i.test(raw)) {
        pubkey = raw.toLowerCase();
      } else {
        throw new Error("expected npub1... or 64-hex pubkey");
      }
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
      setImportText("");
      setKeyMessage("key imported into localStorage");
    } catch (err) {
      setKeyMessage(err instanceof Error ? err.message : String(err));
    }
  };
  const doDelete = () => {
    deleteLocalKey();
    setLocalKeyHex(null);
    setKeyVisible(false);
    setKeyMessage("local key deleted — a new one will be generated on next publish");
  };
  const doRotate = () => {
    deleteLocalKey();
    const { secretKey } = loadOrCreateLocalKey();
    void secretKey;
    setLocalKeyHex(exportLocalKeyHex());
    setKeyMessage("new key generated");
  };
  const copyText = async (v: string) => {
    try {
      await navigator.clipboard.writeText(v);
    } catch {
      /* denied */
    }
  };

  return (
    <main className="mx-auto max-w-4xl px-6 py-8 space-y-6">
      <h1 className="font-display text-2xl font-bold">Settings</h1>

      {/* Relays */}
      <Card className="p-5 space-y-3">
        <h2 className="text-sm font-semibold">Relay pool</h2>
        <table className="w-full text-left text-sm">
          <tbody className="font-mono text-xs">
            {relays.map((r) => (
              <tr key={r} className="border-t border-edge">
                <td className="py-2 pr-2 w-6">
                  <StatusDot state={probes[r] ?? "connecting"} />
                </td>
                <td className="py-2 pr-3 break-all">{r}</td>
                <td className="py-2 text-right">
                  <button
                    onClick={() => removeRelay(r)}
                    className="text-ink-faint hover:text-danger"
                    aria-label={`remove ${r}`}
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex gap-2">
          <MonoInput
            value={newRelay}
            onChange={(e) => setNewRelay(e.target.value)}
            placeholder="wss://relay.example.com"
            onKeyDown={(e) => e.key === "Enter" && addRelay()}
          />
          <Button onClick={addRelay} disabled={!/^wss?:\/\/\S+$/i.test(newRelay.trim())}>
            Add relay
          </Button>
          <Button variant="ghost" onClick={resetRelays}>
            Reset to default
          </Button>
        </div>
        <p className="text-[11px] text-ink-faint">
          Relays are persisted in this browser only. Default: {DEFAULT_RELAYS.join(", ")}
        </p>
      </Card>

      {/* Keys */}
      <Card className="p-5 space-y-3">
        <h2 className="text-sm font-semibold">Nostr keys</h2>
        <div className="flex items-center gap-3 text-sm">
          <span>NIP-07 extension:</span>
          {nip07 ? (
            <Badge tone="verified">
              connected {nip07Pubkey ? `· ${truncPubkey(nip07Pubkey)}` : ""}
            </Badge>
          ) : (
            <Badge tone="info">not detected</Badge>
          )}
        </div>

        <div className="border-t border-edge pt-3 space-y-2">
          <p className="text-xs text-warn">
            ⚠ Local nsec keys never leave your client, but they sit in localStorage —
            use with caution and export a backup.
          </p>
          {localKeyHex ? (
            <>
              <div className="flex items-center gap-2">
                <MonoInput
                  readOnly
                  type={keyVisible ? "text" : "password"}
                  value={localKeyHex}
                  className="flex-1 text-xs"
                  aria-label="local nsec (hex)"
                />
                <Button variant="ghost" onClick={() => setKeyVisible((v) => !v)}>
                  {keyVisible ? "hide" : "show"}
                </Button>
                <Button variant="ghost" onClick={() => copyText(localKeyHex)}>
                  copy
                </Button>
              </div>
              <div className="flex gap-2">
                <Button variant="danger" onClick={doDelete}>
                  Delete key
                </Button>
                <Button variant="secondary" onClick={doRotate}>
                  Rotate / generate new key
                </Button>
              </div>
            </>
          ) : (
            <p className="text-xs text-ink-dim">
              No local key stored yet — one is generated automatically when you first
              publish without a NIP-07 extension.
            </p>
          )}
          <div className="flex gap-2">
            <MonoInput
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="import nsec (64 hex chars)"
              className="flex-1 text-xs"
            />
            <Button variant="secondary" onClick={doImport} disabled={importText.trim().length === 0}>
              Import
            </Button>
          </div>
          {keyMessage && <p className="text-xs font-mono text-ink-dim">{keyMessage}</p>}
        </div>
      </Card>

      {/* Follow list */}
      <Card className="p-5 space-y-3">
        <h2 className="text-sm font-semibold">Web-of-Trust follow list</h2>
        <p className="text-xs text-ink-dim">
          Pubkeys (npub1… or 64-hex) whose kind-2003 events you want to see in the
          Discover "Follows" view.
        </p>
        {follows.length === 0 ? (
          <p className="text-xs text-ink-faint font-mono">empty</p>
        ) : (
          <ul className="font-mono text-xs space-y-1">
            {follows.map((f) => (
              <li key={f} className="flex items-center gap-2">
                <span className="break-all">{f}</span>
                <button
                  onClick={() => removeFollow(f)}
                  className="text-ink-faint hover:text-danger ml-auto"
                  aria-label={`remove ${f}`}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <MonoInput
            value={newFollow}
            onChange={(e) => setNewFollow(e.target.value)}
            placeholder="npub1… or 64-hex pubkey"
            className="flex-1 text-xs"
            onKeyDown={(e) => e.key === "Enter" && addFollow()}
          />
          <Button variant="secondary" onClick={addFollow} disabled={!newFollow.trim()}>
            Add
          </Button>
        </div>
        {followError && <p className="text-xs text-danger font-mono">{followError}</p>}
      </Card>

      {/* Mute list */}
      <Card className="p-5 space-y-3">
        <h2 className="text-sm font-semibold">Mute list</h2>
        <p className="text-xs text-ink-dim">
          Pubkeys whose events are hidden from Discover and Search. Mutings from
          the model detail page also land here.
        </p>
        {mutes.length === 0 ? (
          <p className="text-xs text-ink-faint font-mono">empty</p>
        ) : (
          <ul className="font-mono text-xs space-y-1">
            {mutes.map((m) => (
              <li key={m} className="flex items-center gap-2">
                <span className="break-all">{m}</span>
                <button
                  onClick={() => removeMute(m)}
                  className="text-ink-faint hover:text-danger ml-auto"
                  aria-label={`unmute ${m}`}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <MonoInput
            value={newMute}
            onChange={(e) => setNewMute(e.target.value)}
            placeholder="npub1… or 64-hex pubkey"
            className="flex-1 text-xs"
            onKeyDown={(e) => e.key === "Enter" && addMute()}
          />
          <Button variant="secondary" onClick={addMute} disabled={!newMute.trim()}>
            Add
          </Button>
        </div>
        {muteError && <p className="text-xs text-danger font-mono">{muteError}</p>}
      </Card>

      {/* Cache */}
      <Card className="p-5 space-y-3">
        <h2 className="text-sm font-semibold">Offline cache</h2>
        <p className="text-xs text-ink-dim">
          Previously seen events are cached in localStorage so Discover/Search/Detail
          keep working when relays are unreachable (TTL 30 min, stale-while-revalidate).
        </p>
        <div className="flex items-center gap-3 font-mono text-xs text-ink-dim">
          <span>{cacheCount} cached entries</span>
          <span>·</span>
          <span>{humanSize(cacheBytes)}</span>
        </div>
        <div className="flex gap-2">
          <Button
            variant="danger"
            onClick={() => {
              cacheClear();
              refreshCacheStats();
            }}
          >
            Clear cache
          </Button>
          <Button variant="ghost" onClick={refreshCacheStats}>
            Refresh stats
          </Button>
        </div>
      </Card>

      {/* Privacy */}
      <Card className="p-5 space-y-2">
        <h2 className="text-sm font-semibold">Privacy</h2>
        <label className="flex items-center gap-2 text-sm text-ink-dim">
          <input type="checkbox" checked readOnly className="accent-secondary" />
          No telemetry — the client talks only to the relays you configure; no
          analytics, no phoned-home.
        </label>
      </Card>
    </main>
  );
}