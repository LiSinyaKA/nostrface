/**
 * Discover — OpenWeights v2 Terminal Archive.
 * Hero terminal query bar + quick filters, 6 real-data KPI tiles + survival bar,
 * Models | Datasets tabs, WoT scope, Cards | Table toggle, sort, right rail
 * (Endangered + Recently published), and dense Archive Index table.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowDownToLine,
  Box,
  Check,
  Copy,
  Database,
  HardDrive,
  LayoutGrid,
  Radio,
  Search as SearchIcon,
  Server,
  ShieldCheck,
  Table2,
  Terminal,
  TrendingUp,
} from "lucide-react";
import type { ModelType, ParsedModelEvent } from "@nostrface/core";
import { useModelFeed, useSwarmHealth } from "../lib/feed";
import { healthBucket, resolveHealth } from "../lib/health";
import { paginate, sortRows, type Row, type SortKey } from "../lib/facets";
import { loadFollows, loadMutes } from "../lib/store";
import {
  downloadCommandFor,
  humanSize,
  relativeTime,
  truncPubkey,
} from "../lib/format";
import {
  Button,
  CopyCommand,
  LoadingLine,
  Panel,
  Segmented,
  StatTile,
  StatusDot,
  SurvivalBar,
} from "../components/ui";
import ModelCard from "../components/ModelCard";
import ArchiveTable from "../components/ArchiveTable";
import Pager from "../components/Pager";

type WotScope = "all" | "follows";
type ViewMode = "cards" | "table";

const DISCOVER_SORTS: { value: SortKey; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "seeded", label: "Most Seeded" },
  { value: "largest", label: "Largest" },
  { value: "smallest", label: "Smallest" },
  { value: "name", label: "Name A–Z" },
];

/** Bucket events into 6 daily bars ending today (real event timestamps only). */
function recentDailyBars(items: ParsedModelEvent[], days = 6): { bars: number[]; total7d: number } {
  const nowSec = Math.floor(Date.now() / 1000);
  const daySec = 86400;
  const bars = new Array(days).fill(0);
  let total7d = 0;
  for (const m of items) {
    const ageDays = Math.floor((nowSec - m.event.created_at) / daySec);
    if (ageDays >= 0 && ageDays < 7) total7d += 1;
    if (ageDays >= 0 && ageDays < days) {
      bars[days - 1 - ageDays] += 1;
    }
  }
  return { bars, total7d };
}

export default function Discover() {
  const feed = useModelFeed();
  const { models, status, connectedRelays, error } = feed;
  const { index } = useSwarmHealth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const type: ModelType = params.get("type") === "dataset" ? "dataset" : "model";
  const pageParam = Math.max(1, Number(params.get("page")) || 1);
  const sortParam = (params.get("sort") as SortKey) || "newest";
  const sort: SortKey = DISCOVER_SORTS.some((s) => s.value === sortParam) ? sortParam : "newest";

  const [queryText, setQueryText] = useState("");
  const [scope, setScope] = useState<WotScope>("all");
  const [view, setView] = useState<ViewMode>("cards");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [follows] = useState<string[]>(() => loadFollows());
  const [mutes] = useState<string[]>(() => loadMutes());
  const followSet = useMemo(() => new Set(follows), [follows]);

  // Press '/' outside inputs to focus the hero terminal query bar
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const setNav = (t: ModelType, p: number, s: SortKey = sort) => {
    const next = new URLSearchParams();
    if (t !== "model") next.set("type", t);
    if (p > 1) next.set("page", String(p));
    if (s !== "newest") next.set("sort", s);
    setParams(next, { replace: true });
  };

  const visible = useMemo(() => {
    const muteSet = new Set(mutes);
    let list = models.filter((m) => !muteSet.has(m.event.pubkey));
    if (scope === "follows") {
      list = list.filter((m) => followSet.has(m.event.pubkey));
    }
    return list;
  }, [models, scope, followSet, mutes]);

  const rows: Row[] = useMemo(
    () => visible.map((m) => ({ m, health: resolveHealth(m, index) })),
    [visible, index],
  );

  // Deduplicated-by-infohash catalog metrics (real data only)
  const kpi = useMemo(() => {
    const seen = new Set<string>();
    const modelItems: ParsedModelEvent[] = [];
    const datasetItems: ParsedModelEvent[] = [];
    let bytes = 0;
    let verifiedCount = 0;
    let seeders = 0;
    let leechers = 0;
    let trustedHealth = 0;
    const survival = { immortal: 0, vulnerable: 0, endangered: 0, unknown: 0 };

    for (const r of rows) {
      const k = r.m.infoHashHex.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      if (r.m.type === "dataset") datasetItems.push(r.m);
      else modelItems.push(r.m);
      bytes += r.m.totalSize;
      if (r.m.files.length > 0 && r.m.files.every((f) => Boolean(f.sha256))) verifiedCount += 1;
      seeders += r.health.seeders;
      leechers += r.health.leechers;
      if (r.health.source === "trusted") trustedHealth += 1;
      survival[healthBucket(r.health)] += 1;
    }

    const total = seen.size;
    const modelBars = recentDailyBars(modelItems);
    const datasetBars = recentDailyBars(datasetItems);
    const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

    return {
      total,
      modelsCount: modelItems.length,
      datasetsCount: datasetItems.length,
      modelBars: modelBars.bars,
      model7d: modelBars.total7d,
      datasetBars: datasetBars.bars,
      dataset7d: datasetBars.total7d,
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
  }, [rows]);

  const typeCounts = useMemo(() => {
    const c = { model: 0, dataset: 0 };
    for (const m of visible) c[m.type] += 1;
    return c;
  }, [visible]);

  const sortedOfType = useMemo(() => {
    const filtered = rows.filter((r) => r.m.type === type);
    return sortRows(filtered, {
      q: "",
      type,
      format: [],
      size: [],
      license: [],
      health: [],
      arch: [],
      quant: [],
      sort,
      per: 25,
      page: 1,
    });
  }, [rows, type, sort]);

  const PER = 25;
  const { slice, pages, page } = paginate(sortedOfType, PER, pageParam);

  const [advanceFrom, setAdvanceFrom] = useState<number | null>(null);
  useEffect(() => {
    if (advanceFrom === null) return;
    if (sortedOfType.length > advanceFrom * PER) setNav(type, advanceFrom + 1);
    setAdvanceFrom(null);
  }, [sortedOfType]); // eslint-disable-line react-hooks/exhaustive-deps

  // Right rail: endangered items (fewest seeders first, then largest)
  const endangeredRail = useMemo(() => {
    const seen = new Set<string>();
    return rows
      .filter((r) => {
        const k = r.m.infoHashHex.toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return healthBucket(r.health) === "endangered";
      })
      .sort((a, b) => a.health.seeders - b.health.seeders || b.m.totalSize - a.m.totalSize)
      .slice(0, 4);
  }, [rows]);

  // Right rail: recently published (followed npubs when present, else latest relay events)
  const recentRail = useMemo(() => {
    const followedOnly = rows.filter((r) => followSet.has(r.m.event.pubkey));
    const source = followedOnly.length > 0 ? followedOnly : rows;
    return {
      isFollowedOnly: followedOnly.length > 0,
      items: source.slice(0, 4),
    };
  }, [rows, followSet]);

  const submitHeroSearch = (e: React.FormEvent) => {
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
      /* clipboard denied */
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
    <main className="mx-auto max-w-[1440px] px-4 sm:px-6 py-6 space-y-5">
      {/* Hero Terminal Panel */}
      <Panel className="p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="space-y-1.5">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-primary">
              HYBRID BITTORRENT V1+V2 // HTTP WEB SEEDS // SHA-256 VERIFIED // ZERO CENTRAL SERVER
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
              Uncensorable Open-Weight AI Archive
            </h1>
            <p className="font-mono text-xs text-ink-dim">
              Download &amp; seed open models and datasets peer-to-peer. Indexed on Nostr relays — no account, no single server, no takedowns.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 rounded border border-edge bg-panel-subtle px-3 py-1.5 font-mono text-[11px] text-ink-dim">
            <StatusDot state={dot} />
            <span>
              {status === "open"
                ? `${connectedRelays} relay${connectedRelays === 1 ? "" : "s"} live`
                : status === "connecting"
                  ? "querying relays…"
                  : status === "degraded"
                    ? "cached snapshot"
                    : "offline"}
            </span>
          </div>
        </div>

        {/* Terminal query bar */}
        <form onSubmit={submitHeroSearch} className="flex items-stretch gap-2" role="search">
          <div className="flex-1 flex items-center gap-2.5 rounded border border-edge-strong bg-panel-subtle px-3.5 focus-within:border-primary transition-colors min-w-0">
            <span className="font-mono text-sm font-bold text-primary select-none">&gt;</span>
            <input
              ref={searchInputRef}
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="search models, datasets, infohashes, licenses, architectures..."
              aria-label="Search open-weight models and datasets"
              className="flex-1 min-w-0 bg-transparent py-2.5 font-mono text-xs sm:text-sm text-ink placeholder:text-ink-faint focus:outline-none"
            />
            <kbd className="hidden sm:inline-flex items-center justify-center rounded border border-edge-strong bg-panel px-1.5 py-0.5 font-mono text-[10px] text-ink-faint">
              /
            </kbd>
          </div>
          <Button type="submit" variant="primary" className="px-4 sm:px-5">
            <SearchIcon className="w-3.5 h-3.5" aria-hidden="true" />
            Query
          </Button>
        </form>

        {/* Quick filter chips */}
        <div className="flex items-center gap-2 flex-wrap font-mono text-[11px]">
          <span className="text-ink-faint uppercase tracking-wider text-[10px]">
            Quick filters:
          </span>
          <Link
            to="/search?format=gguf"
            className="rounded border border-edge-strong bg-panel-subtle px-2.5 py-1 text-ink-dim hover:border-primary hover:text-primary transition-colors"
          >
            GGUF
          </Link>
          <Link
            to="/search?format=safetensors"
            className="rounded border border-edge-strong bg-panel-subtle px-2.5 py-1 text-ink-dim hover:border-primary hover:text-primary transition-colors"
          >
            Safetensors
          </Link>
          <Link
            to="/search?type=dataset"
            className="rounded border border-edge-strong bg-panel-subtle px-2.5 py-1 text-ink-dim hover:border-info hover:text-info transition-colors"
          >
            Datasets
          </Link>
          <Link
            to="/search?health=endangered"
            className="rounded border border-danger/50 bg-danger-tint px-2.5 py-1 text-danger hover:bg-danger hover:text-on-primary transition-colors"
          >
            Endangered
          </Link>
        </div>
      </Panel>

      {/* 6 KPI Tiles (100% real catalog data) */}
      <section aria-label="Catalog statistics" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <StatTile
          label="Models"
          value={kpi.modelsCount.toLocaleString()}
          icon={<Box className="w-3.5 h-3.5 text-primary" aria-hidden="true" />}
          bars={kpi.modelBars}
          barTone="bg-primary"
          sub={kpi.model7d > 0 ? `+${kpi.model7d} / 7d` : "kind:2003"}
        />
        <StatTile
          label="Datasets"
          value={kpi.datasetsCount.toLocaleString()}
          icon={<Database className="w-3.5 h-3.5 text-info" aria-hidden="true" />}
          bars={kpi.datasetBars}
          barTone="bg-info"
          sub={kpi.dataset7d > 0 ? `+${kpi.dataset7d} / 7d` : "parquet / data"}
        />
        <StatTile
          label="Indexed"
          value={humanSize(kpi.bytes)}
          icon={<HardDrive className="w-3.5 h-3.5 text-primary" aria-hidden="true" />}
          sub={`${kpi.verifiedCount}/${kpi.total} SHA-256`}
        />
        <StatTile
          label="Live Seeders"
          value={kpi.seeders.toLocaleString()}
          tone="text-ok"
          icon={<Activity className="w-3.5 h-3.5 text-ok" aria-hidden="true" />}
          sub={`${kpi.trustedHealth} trusted`}
        />
        <StatTile
          label="Leechers"
          value={kpi.leechers.toLocaleString()}
          tone="text-warn"
          icon={<ArrowDownToLine className="w-3.5 h-3.5 text-warn" aria-hidden="true" />}
          sub={`S:L ${ratioLabel}`}
        />
        <Panel className="p-3.5 flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-ink-faint truncate">
              Swarm Survival
            </span>
            <Link to="/swarm" className="text-primary hover:underline font-mono text-[10px]">
              <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
          <SurvivalBar
            immortal={kpi.survival.immortal}
            vulnerable={kpi.survival.vulnerable}
            endangered={kpi.survival.endangered}
            unknown={kpi.survival.unknown}
            heightClass="h-2.5"
          />
          <div className="flex items-center justify-between gap-1 font-mono text-[10px] tabular-nums">
            <span className="text-ok">{kpi.immPct}% IMM</span>
            <span className="text-warn">{kpi.vulPct}% VUL</span>
            <span className="text-danger">{kpi.endPct}% END</span>
          </div>
        </Panel>
      </section>

      {/* Toolbar: Models|Datasets, Scope, Cards|Table, Sort */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 flex-wrap">
          <Segmented<ModelType>
            ariaLabel="Artifact type"
            value={type}
            onChange={(t) => setNav(t, 1)}
            options={[
              {
                value: "model",
                label: `Models (${typeCounts.model}${feed.hasMore ? "+" : ""})`,
              },
              {
                value: "dataset",
                label: `Datasets (${typeCounts.dataset}${feed.hasMore ? "+" : ""})`,
              },
            ]}
          />
          <Segmented<WotScope>
            ariaLabel="Trust scope"
            value={scope}
            onChange={setScope}
            options={[
              { value: "all", label: "All Relays" },
              { value: "follows", label: `Follows (${follows.length})` },
            ]}
          />
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Segmented<ViewMode>
            ariaLabel="View mode"
            value={view}
            onChange={setView}
            options={[
              {
                value: "cards",
                label: (
                  <>
                    <LayoutGrid className="w-3 h-3" aria-hidden="true" />
                    Cards
                  </>
                ),
              },
              {
                value: "table",
                label: (
                  <>
                    <Table2 className="w-3 h-3" aria-hidden="true" />
                    Table
                  </>
                ),
              },
            ]}
          />
          <label className="inline-flex items-center gap-2 font-mono text-[11px] text-ink-dim">
            <span className="uppercase tracking-wider text-[10px] text-ink-faint">Sort:</span>
            <select
              value={sort}
              onChange={(e) => setNav(type, 1, e.target.value as SortKey)}
              className="rounded border border-edge-strong bg-panel px-2.5 py-1.5 font-mono text-[11px] text-ink focus:outline-none focus:border-primary"
              aria-label="Sort results"
            >
              {DISCOVER_SORTS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Notices & states */}
      {scope === "follows" && follows.length === 0 && (
        <Panel className="p-4 border-warn/50 bg-warn-tint font-mono text-xs text-warn flex items-center justify-between gap-3 flex-wrap">
          <span>
            Your Web-of-Trust follow list is empty — add trusted publisher or scraper npubs in Settings.
          </span>
          <Link to="/settings#wot" className="underline font-semibold">
            Open Settings →
          </Link>
        </Panel>
      )}

      {(status === "connecting" || status === "degraded") && models.length === 0 && (
        <Panel className="p-5">
          <LoadingLine text="querying configured Nostr relays for kind-2003 events..." />
        </Panel>
      )}

      {error && (
        <Panel className="p-4 border-danger/50 bg-danger-tint font-mono text-xs text-danger break-all">
          {error}
        </Panel>
      )}

      {/* Main 2-column workspace + right rail */}
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_320px] gap-5 items-start">
        <div className="space-y-4 min-w-0">
          {status !== "error" && status !== "connecting" && models.length === 0 && !error && (
            <Panel className="p-10 text-center space-y-3">
              <p className="font-display text-base font-semibold text-ink">
                No kind-2003 artifacts indexed yet
              </p>
              <p className="font-mono text-xs text-ink-dim max-w-md mx-auto">
                Publish a model or dataset from the web wizard or CLI, or add additional Nostr relays in Settings.
              </p>
              <div className="flex items-center justify-center gap-2 pt-2">
                <Link
                  to="/publish"
                  className="inline-flex items-center rounded bg-primary px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-on-primary hover:bg-primary-hover"
                >
                  Publish Artifact
                </Link>
                <Link
                  to="/settings#relays"
                  className="inline-flex items-center rounded border border-edge-strong px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-ink hover:border-primary hover:text-primary"
                >
                  Configure Relays
                </Link>
              </div>
            </Panel>
          )}

          {scope === "follows" && follows.length > 0 && visible.length === 0 && (
            <Panel className="p-8 text-center font-mono text-xs text-ink-dim">
              No events from the {follows.length} pubkey(s) you follow.
            </Panel>
          )}

          {visible.length > 0 && sortedOfType.length === 0 && (
            <Panel className="p-8 text-center font-mono text-xs text-ink-dim">
              No {type === "dataset" ? "datasets" : "models"} on the configured relays yet.
            </Panel>
          )}

          {slice.length > 0 &&
            (view === "cards" ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {slice.map(({ m, health }) => (
                  <ModelCard
                    key={m.event.id}
                    m={m}
                    health={health}
                    followed={followSet.has(m.event.pubkey)}
                  />
                ))}
              </div>
            ) : (
              <ArchiveTable
                rows={slice}
                follows={followSet}
                label={`${type === "dataset" ? "Datasets" : "Models"} table`}
              />
            ))}

          {(sortedOfType.length > PER || feed.hasMore) && (
            <Pager
              page={page}
              pages={pages}
              per={PER}
              total={sortedOfType.length}
              hasMore={feed.hasMore}
              loadingOlder={feed.loadingOlder}
              onPage={(p) => setNav(type, p)}
              onLoadOlder={async () => {
                if ((await feed.loadOlder()) > 0) setAdvanceFrom(page);
              }}
            />
          )}
        </div>

        {/* Right Rail: Endangered + Recently Published */}
        <aside className="space-y-4 min-w-0" aria-label="Swarm alerts and recent activity">
          {/* Endangered panel */}
          <Panel className="p-4 border-danger/35 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-danger">
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                Endangered — needs seeders
              </div>
              <span className="font-mono text-[10px] text-ink-faint">
                {kpi.survival.endangered} critical
              </span>
            </div>
            {endangeredRail.length === 0 ? (
              <p className="font-mono text-[11px] text-ink-faint py-2">
                No endangered swarms reported right now.
              </p>
            ) : (
              <div className="space-y-2">
                {endangeredRail.map(({ m, health }) => (
                  <div
                    key={m.infoHashHex}
                    className="rounded border border-edge bg-panel-subtle p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <Link
                        to={`/model/${m.infoHashHex}`}
                        className="font-display text-xs font-semibold text-ink hover:text-primary block truncate"
                        title={m.title}
                      >
                        {m.title}
                      </Link>
                      <div className="font-mono text-[10px] text-ink-faint mt-0.5 tabular-nums">
                        <span className="text-danger font-semibold">
                          {health.seeders} seeder{health.seeders === 1 ? "" : "s"}
                        </span>{" "}
                        · {humanSize(m.totalSize)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copySeedCmd(m.infoHashHex, m)}
                      className="inline-flex items-center gap-1 rounded border border-danger/50 bg-danger-tint px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-danger hover:bg-danger hover:text-on-primary transition-colors shrink-0 cursor-pointer"
                      title={`Copy: ${downloadCommandFor(m, true)}`}
                    >
                      {copiedId === m.infoHashHex ? (
                        <Check className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3 h-3" aria-hidden="true" />
                      )}
                      {copiedId === m.infoHashHex ? "Copied" : "Seed"}
                    </button>
                  </div>
                ))}
              </div>
            )}
            <Link
              to="/swarm"
              className="block font-mono text-[11px] text-primary hover:underline pt-1"
            >
              Open Swarm Telemetry &amp; Pledge Calculator →
            </Link>
          </Panel>

          {/* Recently published */}
          <Panel className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-ink">
                <Radio className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                Recently published
              </div>
              <span className="font-mono text-[10px] text-primary">
                {recentRail.isFollowedOnly ? "Followed npubs" : "Relay stream"}
              </span>
            </div>
            {recentRail.items.length === 0 ? (
              <p className="font-mono text-[11px] text-ink-faint py-2">
                Waiting for kind-2003 events…
              </p>
            ) : (
              <ul className="divide-y divide-edge/70">
                {recentRail.items.map(({ m }) => (
                  <li key={m.event.id} className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-[10px] text-primary truncate">
                        {truncPubkey(m.event.pubkey)} ·{" "}
                        <span className="text-ink-faint">{relativeTime(m.event.created_at)}</span>
                      </div>
                      <Link
                        to={`/model/${m.infoHashHex}`}
                        className="font-mono text-xs text-ink hover:text-primary block truncate mt-0.5"
                        title={m.title}
                      >
                        {m.title}
                      </Link>
                    </div>
                    {m.totalSize > 0 && (
                      <span className="rounded border border-edge bg-panel-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink-dim shrink-0 tabular-nums">
                        {humanSize(m.totalSize)}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </aside>
      </div>

      {/* Get Started with nf CLI 3-card strip */}
      <section aria-label="Get started with nf CLI" className="space-y-3 pt-2">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-primary" aria-hidden="true" />
            <h2 className="font-display text-base font-bold text-ink">
              Get Started with the <code className="font-mono text-primary">nf</code> CLI
            </h2>
          </div>
          <Link to="/cli" className="font-mono text-xs text-primary hover:underline">
            Full CLI &amp; Node Docs →
          </Link>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Panel className="p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-mono text-xs font-semibold text-ink">
                <Terminal className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                1. Install <code className="text-primary">nf</code> &amp; <code className="text-primary">nf-relay</code>
              </div>
              <p className="font-mono text-[11px] text-ink-dim">
                macOS &amp; Linux (Node.js 22+). Zero accounts, MIT licensed.
              </p>
            </div>
            <CopyCommand command="curl -fsSL https://nostrface.co/install.sh | sh" compact />
            <Link to="/cli" className="font-mono text-[11px] text-primary hover:underline">
              Download .tar.gz or inspect script →
            </Link>
          </Panel>

          <Panel className="p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-mono text-xs font-semibold text-ink">
                <ArrowDownToLine className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
                2. Pull &amp; Verify Weights
              </div>
              <p className="font-mono text-[11px] text-ink-dim">
                Multi-source BitTorrent + WebSeeds with automatic SHA-256 checks.
              </p>
            </div>
            <CopyCommand command="nf pull Qwen/Qwen4-35B-A3B --seed" compact />
            <Link to="/swarm" className="font-mono text-[11px] text-primary hover:underline">
              Rescue endangered swarms →
            </Link>
          </Panel>

          <Panel className="p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-mono text-xs font-semibold text-ink">
                <Server className="w-3.5 h-3.5 text-info" aria-hidden="true" />
                3. Run an Independent Relay
              </div>
              <p className="font-mono text-[11px] text-ink-dim">
                Zero model weight storage (~60 MB RAM). Mirror via VPS or Tor .onion.
              </p>
            </div>
            <CopyCommand command="nf-relay --port=7777 --data=./events.json" compact />
            <Link to="/cli" className="font-mono text-[11px] text-primary hover:underline">
              Relay &amp; Tor setup guide →
            </Link>
          </Panel>
        </div>
      </section>

      {/* Archive Index dense table below cards view */}
      {view === "cards" && slice.length > 0 && (
        <section className="space-y-2.5 pt-2">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
              <h2 className="font-display text-base font-bold text-ink">Archive Index</h2>
            </div>
            <div className="flex items-center gap-3 font-mono text-[11px] text-ink-faint">
              <span>
                SHOWING {slice.length} OF {sortedOfType.length}
                {feed.hasMore ? "+" : ""} {type === "dataset" ? "DATASETS" : "MODELS"}
              </span>
              <Link to="/search" className="text-primary hover:underline">
                Full Faceted Search →
              </Link>
            </div>
          </div>
          <ArchiveTable rows={slice} follows={followSet} label="Archive Index" />
        </section>
      )}
    </main>
  );
}
