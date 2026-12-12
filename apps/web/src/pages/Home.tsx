/**
 * Home (`/`) — NostrFace high-impact landing page.
 * Hero terminal query bar + quick browse chips, live KPI strip from relay data,
 * Featured Swarms (top 6 healthiest), Endangered Needs Seeders strip,
 * and 3-card "Get Started in Seconds" onboarding for `nf` CLI & `nf-relay`.
 * Full catalog feed lives at `/discover`.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowRight,
  Check,
  Copy,
  Search as SearchIcon,
  Server,
  Terminal,
} from "lucide-react";
import type { ParsedModelEvent } from "@nostrface/core";
import { useModelFeed, useSwarmHealth } from "../lib/feed";
import { healthBucket, resolveHealth } from "../lib/health";
import { loadFollows, loadMutes } from "../lib/store";
import { downloadCommandFor, humanSize } from "../lib/format";
import {
  Button,
  CopyCommand,
  LoadingLine,
  Panel,
  StatusDot,
  SurvivalBar,
} from "../components/ui";
import ModelCard from "../components/ModelCard";

export default function Home() {
  const { models, status, connectedRelays, error } = useModelFeed();
  const { index } = useSwarmHealth();
  const navigate = useNavigate();
  const searchRef = useRef<HTMLInputElement>(null);

  const [queryText, setQueryText] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [follows] = useState<string[]>(() => loadFollows());
  const [mutes] = useState<string[]>(() => loadMutes());
  const followSet = useMemo(() => new Set(follows), [follows]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Deduplicated-by-infohash catalog rows
  const catalog = useMemo(() => {
    const muteSet = new Set(mutes);
    const seen = new Set<string>();
    const out = [];
    for (const m of models) {
      if (muteSet.has(m.event.pubkey)) continue;
      const k = m.infoHashHex.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ m, health: resolveHealth(m, index) });
    }
    return out;
  }, [models, index, mutes]);

  const kpi = useMemo(() => {
    const modelItems: ParsedModelEvent[] = [];
    const datasetItems: ParsedModelEvent[] = [];
    let bytes = 0;
    let verifiedCount = 0;
    let seeders = 0;
    let leechers = 0;
    let trustedHealth = 0;
    const survival = { immortal: 0, vulnerable: 0, endangered: 0, unknown: 0 };

    for (const r of catalog) {
      if (r.m.type === "dataset") datasetItems.push(r.m);
      else modelItems.push(r.m);
      bytes += r.m.totalSize;
      if (r.m.files.length > 0 && r.m.files.every((f) => Boolean(f.sha256))) verifiedCount += 1;
      seeders += r.health.seeders;
      leechers += r.health.leechers;
      if (r.health.source === "trusted") trustedHealth += 1;
      survival[healthBucket(r.health)] += 1;
    }

    const total = catalog.length;
    const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

    return {
      total,
      modelsCount: modelItems.length,
      datasetsCount: datasetItems.length,
      bytes,
      verifiedCount,
      seeders,
      leechers,
      trustedHealth,
      survival,
      immPct: pct(survival.immortal),
      vulPct: pct(survival.vulnerable),
      endPct: pct(survival.endangered),
    };
  }, [catalog]);

  // Featured: healthiest / most seeded items (trusted first, then seeders desc)
  const featured = useMemo(
    () =>
      [...catalog]
        .sort(
          (a, b) =>
            b.health.seeders - a.health.seeders ||
            Number(b.health.source === "trusted") - Number(a.health.source === "trusted") ||
            b.m.event.created_at - a.m.event.created_at,
        )
        .slice(0, 6),
    [catalog],
  );

  // Endangered: fewest seeders (<3) and largest payload at risk
  const endangered = useMemo(
    () =>
      catalog
        .filter((r) => healthBucket(r.health) === "endangered")
        .sort((a, b) => a.health.seeders - b.health.seeders || b.m.totalSize - a.m.totalSize)
        .slice(0, 4),
    [catalog],
  );

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = queryText.trim();
    navigate(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  };

  const copySeedCmd = async (id: string, m: ParsedModelEvent) => {
    try {
      await navigator.clipboard.writeText(downloadCommandFor(m, true));
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    } catch {
      /* denied */
    }
  };

  const dot =
    status === "open"
      ? "online"
      : status === "degraded"
        ? "connecting"
        : status === "error"
          ? "offline"
          : "connecting";

  const ratioLabel =
    kpi.leechers > 0 ? `${(kpi.seeders / kpi.leechers).toFixed(1)}:1` : kpi.seeders > 0 ? "∞" : "—";

  return (
    <main className="mx-auto max-w-[1280px] px-4 sm:px-6 pb-8 space-y-10">
      {/* Centered Hero — open editorial typography over subtle terminal grid */}
      <section className="pt-8 sm:pt-12 pb-2 text-center space-y-6">
        <div className="inline-flex items-center gap-2 rounded-full border border-edge bg-panel px-3 py-1 font-mono text-[11px] text-ink-dim">
          <StatusDot state={dot} />
          <span>
            {status === "open"
              ? `${connectedRelays} Nostr relay${connectedRelays === 1 ? "" : "s"} live`
              : status === "connecting"
                ? "connecting to Nostr relays…"
                : status === "degraded"
                  ? "cached relay snapshot"
                  : "offline"}
          </span>
          <span className="text-ink-faint">·</span>
          <Link to="/cli" className="text-primary font-semibold hover:underline">
            Install nf CLI →
          </Link>
        </div>

        <div className="space-y-3 max-w-3xl mx-auto">
          <h1 className="font-display text-4xl sm:text-5xl md:text-[56px] font-bold tracking-tight text-ink leading-[1.06]">
            The uncensorable archive for{" "}
            <span className="text-primary">open-weight AI.</span>
          </h1>
          <p className="font-sans text-sm sm:text-base text-ink-dim leading-relaxed max-w-2xl mx-auto">
            Open models and datasets preserved across BitTorrent v1+v2 swarms, HTTP WebSeeds, and decentralized{" "}
            <code className="font-mono text-xs sm:text-sm rounded border border-edge bg-panel px-1.5 py-0.5 text-ink">
              Nostr
            </code>{" "}
            relays.
          </p>
          <p className="font-mono text-[11px] text-ink-faint">
            MIT-licensed · SHA-256 verified · zero central storage · zero accounts · anyone can mirror it.
          </p>
        </div>

        {/* Centered Search bar */}
        <form
          onSubmit={submitSearch}
          className="max-w-2xl mx-auto flex items-stretch gap-2"
          role="search"
        >
          <div className="flex-1 flex items-center gap-2.5 rounded border border-edge-strong bg-panel px-3.5 focus-within:border-primary transition-colors min-w-0">
            <span className="font-mono text-sm font-bold text-primary select-none">&gt;</span>
            <input
              ref={searchRef}
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Search models & datasets (e.g. Qwen, DeepSeek, GGUF)..."
              aria-label="Search open-weight models and datasets"
              className="flex-1 min-w-0 bg-transparent py-3 font-mono text-xs sm:text-sm text-ink placeholder:text-ink-faint focus:outline-none"
            />
            <kbd className="hidden sm:inline-flex items-center justify-center rounded border border-edge-strong bg-panel-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink-faint">
              /
            </kbd>
          </div>
          <Button type="submit" variant="primary" className="px-5">
            <SearchIcon className="w-3.5 h-3.5" aria-hidden="true" />
            Search
          </Button>
        </form>

        {/* Browse shortcuts */}
        <div className="flex items-center justify-center gap-2 flex-wrap font-mono text-[11px]">
          <span className="text-ink-faint uppercase tracking-wider text-[10px]">Browse:</span>
          <Link
            to="/discover"
            className="rounded border border-edge-strong bg-panel px-2.5 py-1 text-ink hover:border-primary hover:text-primary transition-colors"
          >
            Models
          </Link>
          <Link
            to="/discover?type=dataset"
            className="rounded border border-edge-strong bg-panel px-2.5 py-1 text-ink-dim hover:border-info hover:text-info transition-colors"
          >
            Datasets
          </Link>
          <Link
            to="/search?format=gguf"
            className="rounded border border-edge-strong bg-panel px-2.5 py-1 text-ink-dim hover:border-primary hover:text-primary transition-colors"
          >
            GGUF Quants
          </Link>
          <Link
            to="/search?format=safetensors"
            className="rounded border border-edge-strong bg-panel px-2.5 py-1 text-ink-dim hover:border-primary hover:text-primary transition-colors"
          >
            Safetensors
          </Link>
          <Link
            to="/search?health=endangered"
            className="rounded border border-danger/50 bg-danger-tint px-2.5 py-1 text-danger hover:bg-danger hover:text-on-primary transition-colors"
          >
            Endangered
          </Link>
        </div>
      </section>

      {/* Unified 4-Column Network Summary Panel */}
      <section aria-label="Network statistics">
        <Panel className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-edge overflow-hidden">
          <div className="p-5 space-y-1.5">
            <div className="font-mono text-[11px] text-ink-faint">Verified Archives</div>
            <div className="font-display text-3xl font-bold text-primary tabular-nums">
              {kpi.verifiedCount.toLocaleString()}
            </div>
            <div className="font-mono text-[11px] text-ink-dim tabular-nums">
              {humanSize(kpi.bytes)} indexed · {kpi.total > 0 ? Math.round((kpi.verifiedCount / kpi.total) * 100) : 0}% SHA-256
            </div>
          </div>

          <div className="p-5 space-y-1.5">
            <div className="font-mono text-[11px] text-ink-faint">Catalog</div>
            <div className="font-display text-3xl font-bold text-ink tabular-nums">
              {kpi.total.toLocaleString()}
            </div>
            <div className="font-mono text-[11px] text-ink-dim tabular-nums">
              {kpi.modelsCount} models · {kpi.datasetsCount} datasets
            </div>
          </div>

          <div className="p-5 space-y-1.5">
            <div className="font-mono text-[11px] text-ink-faint">Live Swarm</div>
            <div className="font-display text-3xl font-bold text-ok tabular-nums">
              {kpi.seeders.toLocaleString()}
            </div>
            <div className="font-mono text-[11px] text-ink-dim tabular-nums">
              seeders · {kpi.leechers.toLocaleString()} leechers · S:L {ratioLabel}
            </div>
          </div>

          <div className="p-5 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-ink-faint">Swarm Survival</span>
              <Link to="/swarm" className="font-mono text-[11px] text-primary hover:underline">
                Telemetry →
              </Link>
            </div>
            <div className="font-display text-3xl font-bold text-ok tabular-nums leading-none">
              {kpi.immPct}%
            </div>
            <div className="space-y-1.5">
              <SurvivalBar
                immortal={kpi.survival.immortal}
                vulnerable={kpi.survival.vulnerable}
                endangered={kpi.survival.endangered}
                unknown={kpi.survival.unknown}
                heightClass="h-2"
              />
              <div className="flex items-center justify-between font-mono text-[10px] tabular-nums">
                <span className="text-ok">{kpi.immPct}% immortal</span>
                <span className="text-warn">{kpi.vulPct}% vulnerable</span>
                <span className="text-danger">{kpi.endPct}% endangered</span>
              </div>
            </div>
          </div>
        </Panel>
      </section>

      {error && (
        <Panel className="p-4 border-danger/50 bg-danger-tint font-mono text-xs text-danger break-all">
          {error}
        </Panel>
      )}

      {/* Featured Archives */}
      <section aria-label="Featured archives" className="space-y-4">
        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div>
            <h2 className="font-display text-xl font-bold text-ink">Featured Archives</h2>
            <p className="font-mono text-xs text-ink-dim mt-0.5">
              Verified open weights and datasets actively swarming across BitTorrent and Nostr.
            </p>
          </div>
          <Link
            to="/discover"
            className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-primary hover:underline"
          >
            Explore all {kpi.total} archives
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        {status === "connecting" && featured.length === 0 ? (
          <Panel className="p-6">
            <LoadingLine text="querying configured Nostr relays…" />
          </Panel>
        ) : featured.length === 0 ? (
          <Panel className="p-8 text-center font-mono text-xs text-ink-dim">
            No artifacts indexed yet. Check relay settings or publish the first archive.
          </Panel>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {featured.map(({ m, health }) => (
              <ModelCard
                key={m.event.id}
                m={m}
                health={health}
                followed={followSet.has(m.event.pubkey)}
              />
            ))}
          </div>
        )}
      </section>

      {/* Endangered Rescue Strip */}
      {endangered.length > 0 && (
        <section aria-label="Endangered archives" className="space-y-4">
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <div>
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-danger" aria-hidden="true" />
                <h2 className="font-display text-xl font-bold text-ink">Endangered Archives</h2>
              </div>
              <p className="font-mono text-xs text-ink-dim mt-0.5">
                Large open weights with fewer than 3 active seeders — pledge spare disk to keep them alive.
              </p>
            </div>
            <Link
              to="/swarm"
              className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-danger hover:underline"
            >
              Open Pledge Simulator ({kpi.survival.endangered} endangered)
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
            {endangered.map(({ m, health }) => (
              <Panel key={m.infoHashHex} className="p-4 border-danger/35 flex flex-col justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <Link
                    to={`/model/${m.infoHashHex}`}
                    className="font-display text-sm font-bold text-ink hover:text-primary block truncate"
                    title={m.title}
                  >
                    {m.title}
                  </Link>
                  <div className="font-mono text-[10px] text-ink-faint truncate">{m.modelId}</div>
                </div>
                <div className="flex items-center justify-between gap-2 font-mono text-xs">
                  <span className="text-danger font-semibold tabular-nums">
                    {health.seeders} seeder{health.seeders === 1 ? "" : "s"}
                  </span>
                  <span className="text-ink-dim tabular-nums">{humanSize(m.totalSize)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => copySeedCmd(m.infoHashHex, m)}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded border border-danger/50 bg-danger-tint py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-danger hover:bg-danger hover:text-on-primary transition-colors cursor-pointer"
                  title={`Copy: ${downloadCommandFor(m, true)}`}
                >
                  {copiedId === m.infoHashHex ? (
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {copiedId === m.infoHashHex ? "Copied seed cmd" : "Copy Seed Command"}
                </button>
              </Panel>
            ))}
          </div>
        </section>
      )}

      {/* Get Started in Seconds — 3-card CLI / Node onboarding */}
      <section aria-label="Get started with NostrFace" className="space-y-4">
        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div>
            <h2 className="font-display text-xl font-bold text-ink">Get Started in Seconds</h2>
            <p className="font-mono text-xs text-ink-dim mt-0.5">
              Use NostrFace as a verified pull client, volunteer seeder, or independent Nostr relay.
            </p>
          </div>
          <Link
            to="/cli"
            className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-primary hover:underline"
          >
            CLI &amp; Node Docs
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Panel className="p-5 flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 font-display text-base font-bold text-ink">
                <Terminal className="w-4 h-4 text-primary" aria-hidden="true" />
                Install the <code className="font-mono text-primary">nf</code> CLI
              </div>
              <p className="font-mono text-xs text-ink-dim leading-relaxed">
                Pre-built bundle for macOS &amp; Linux (Node.js 22+). Zero accounts, MIT-licensed.
              </p>
            </div>
            <CopyCommand command="curl -fsSL https://nostrface.co/install.sh | sh" compact />
            <Link to="/cli" className="font-mono text-xs text-primary hover:underline">
              Install guide &amp; .tar.gz →
            </Link>
          </Panel>

          <Panel className="p-5 flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 font-display text-base font-bold text-ink">
                <ArrowDownToLine className="w-4 h-4 text-ok" aria-hidden="true" />
                Pull &amp; Verify Weights
              </div>
              <p className="font-mono text-xs text-ink-dim leading-relaxed">
                SHA-256 verified multi-source downloads via BitTorrent peers + HTTP WebSeeds.
              </p>
            </div>
            <CopyCommand command="nf pull Qwen/Qwen4-35B-A3B --seed" compact />
            <Link to="/discover" className="font-mono text-xs text-primary hover:underline">
              Browse all models &amp; datasets →
            </Link>
          </Panel>

          <Panel className="p-5 flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 font-display text-base font-bold text-ink">
                <Server className="w-4 h-4 text-info" aria-hidden="true" />
                Run an Independent Relay
              </div>
              <p className="font-mono text-xs text-ink-dim leading-relaxed">
                Zero central weight storage (~60 MB RAM). Mirror the Nostr index on any VPS or Tor .onion.
              </p>
            </div>
            <CopyCommand command="nf-relay --port=7777 --data=./events.json" compact />
            <Link to="/cli" className="font-mono text-xs text-primary hover:underline">
              Relay &amp; Tor setup →
            </Link>
          </Panel>
        </div>
      </section>
    </main>
  );
}
