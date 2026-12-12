/**
 * Search (PRD §5.2 + P2P slice): Models | Datasets tabs, a facet sidebar
 * (format, size bucket, license, health, architecture, quantization), sorts
 * and client-side pagination over the relay-fed kind-2003 cache. Every bit
 * of state lives in the URL query string so links are shareable.
 */
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { ModelType } from "@openweights/core";
import { useModelFeed, useSwarmHealth } from "../lib/feed";
import { loadMutes } from "../lib/store";
import { resolveHealth } from "../lib/health";
import {
  FORMAT_FACETS,
  HEALTH_FACETS,
  SIZE_BUCKETS,
  SORTS,
  applyFacets,
  baseRows,
  facetCounts,
  paginate,
  readFacetState,
  writeFacetState,
  type FacetState,
  type ListFacetKey,
  type Row,
  type SortKey,
} from "../lib/facets";
import { Badge, Card, LoadingLine, Segmented } from "../components/ui";
import ModelCard from "../components/ModelCard";
import Pager from "../components/Pager";

export default function Search() {
  const [params, setParams] = useSearchParams();
  const s = readFacetState(params);
  const feed = useModelFeed();
  const { models, status, error } = feed;
  const { index } = useSwarmHealth();
  const [mutes] = useState<string[]>(() => loadMutes());

  const update = (patch: Partial<FacetState>, resetPage = true) => {
    const next = { ...s, ...patch };
    if (resetPage && patch.page === undefined) next.page = 1;
    setParams(writeFacetState(next), { replace: true });
  };

  const rows: Row[] = useMemo(() => {
    const muteSet = new Set(mutes);
    return models
      .filter((m) => !muteSet.has(m.event.pubkey))
      .map((m) => ({ m, health: resolveHealth(m, index) }));
  }, [models, mutes, index]);

  const typeCounts = useMemo(() => {
    const c = { model: 0, dataset: 0 };
    for (const r of rows) c[r.m.type] += 1;
    return c;
  }, [rows]);

  const results = useMemo(() => applyFacets(rows, s), [rows, params]); // eslint-disable-line react-hooks/exhaustive-deps
  const { slice, pages, page } = paginate(results, s.per, s.page);

  const dynamicOptions = (key: "license" | "arch" | "quant"): string[] => {
    const set = new Set<string>(s[key]);
    for (const r of baseRows(rows, s)) {
      const v = key === "license" ? r.m.license : key === "arch" ? r.m.architecture : r.m.quantization;
      if (v) set.add(v);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  };

  const toggle = (key: ListFacetKey, value: string) => {
    const cur = s[key];
    update({ [key]: cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value] });
  };

  const activeCount =
    s.format.length + s.size.length + s.license.length + s.health.length + s.arch.length + s.quant.length;

  // After a relay `until` fetch, advance to the next page only once the
  // filtered results actually spill past the current one.
  const [advanceFrom, setAdvanceFrom] = useState<number | null>(null);
  useEffect(() => {
    if (advanceFrom === null) return;
    if (results.length > advanceFrom * s.per) update({ page: advanceFrom + 1 }, false);
    setAdvanceFrom(null);
  }, [results]); // eslint-disable-line react-hooks/exhaustive-deps
  const loadOlder = async () => {
    const added = await feed.loadOlder();
    if (added > 0) setAdvanceFrom(page);
  };

  const dot = status === "open" ? "online" : status === "error" ? "offline" : "connecting";

  return (
    <main className="mx-auto max-w-6xl px-6 py-8 space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <Segmented<ModelType>
          value={s.type}
          onChange={(type) => update({ type, license: [], arch: [], quant: [] })}
          options={[
            { value: "model", label: `Models (${typeCounts.model})` },
            { value: "dataset", label: `Datasets (${typeCounts.dataset})` },
          ]}
        />
        <label className="flex items-center gap-2 text-xs text-ink-dim">
          sort
          <select
            value={s.sort}
            onChange={(e) => update({ sort: e.target.value as SortKey })}
            className="rounded-lg border border-edge bg-surface px-3 py-1.5 text-xs text-ink focus:outline-none focus:border-primary"
            aria-label="sort"
          >
            {SORTS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-6">
        <aside className="space-y-5" aria-label="filters">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold">Filters</h2>
            {activeCount > 0 && (
              <button
                type="button"
                className="text-xs text-primary hover:underline"
                onClick={() =>
                  update({ format: [], size: [], license: [], health: [], arch: [], quant: [] })
                }
              >
                clear {activeCount}
              </button>
            )}
          </div>
          <FacetGroup
            title="Format"
            options={[...FORMAT_FACETS]}
            selected={s.format}
            counts={facetCounts(rows, s, "format")}
            onToggle={(v) => toggle("format", v)}
          />
          <FacetGroup
            title="Size"
            options={SIZE_BUCKETS.map((b) => b.value)}
            labels={Object.fromEntries(SIZE_BUCKETS.map((b) => [b.value, b.label]))}
            selected={s.size}
            counts={facetCounts(rows, s, "size")}
            onToggle={(v) => toggle("size", v)}
          />
          <FacetGroup
            title="Health"
            options={HEALTH_FACETS}
            selected={s.health}
            counts={facetCounts(rows, s, "health")}
            onToggle={(v) => toggle("health", v)}
            hint="trusted scrape if a followed reporter vouched, else claimed"
          />
          <FacetGroup
            title="License"
            options={dynamicOptions("license")}
            selected={s.license}
            counts={facetCounts(rows, s, "license")}
            onToggle={(v) => toggle("license", v)}
          />
          {s.type === "model" && (
            <>
              <FacetGroup
                title="Architecture"
                options={dynamicOptions("arch")}
                selected={s.arch}
                counts={facetCounts(rows, s, "arch")}
                onToggle={(v) => toggle("arch", v)}
              />
              <FacetGroup
                title="Quantization"
                options={dynamicOptions("quant")}
                selected={s.quant}
                counts={facetCounts(rows, s, "quant")}
                onToggle={(v) => toggle("quant", v)}
              />
            </>
          )}
        </aside>

        <section className="space-y-4 min-w-0">
          <form onSubmit={(e) => e.preventDefault()} className="flex gap-2" aria-label="search">
            <input
              value={s.q}
              onChange={(e) => update({ q: e.target.value })}
              placeholder={s.type === "dataset" ? 'search "fineweb parquet" …' : 'search "qwen 72b q4" …'}
              className="flex-1 rounded-lg border border-edge bg-surface px-4 py-2.5 text-sm placeholder:text-ink-faint focus:outline-none focus:border-primary"
            />
          </form>

          <div className="flex items-center gap-3 flex-wrap">
            <Badge tone="info">
              {results.length} {s.type === "dataset" ? "dataset" : "model"}
              {results.length === 1 ? "" : "s"}
              {s.q.trim() ? ` for "${s.q.trim()}"` : ""}
            </Badge>
            {status === "connecting" ? (
              <LoadingLine text="querying relays..." />
            ) : (
              <span className="flex items-center gap-1.5 font-mono text-[11px] text-ink-faint">
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    dot === "online" ? "bg-secondary" : dot === "offline" ? "bg-danger" : "bg-warn ow-pulse"
                  }`}
                />
                {status}
              </span>
            )}
          </div>

          {error && (
            <Card className="p-4 text-sm text-danger border-danger/40 font-mono break-all">{error}</Card>
          )}

          {status !== "error" && status !== "connecting" && results.length === 0 && (
            <Card className="p-8 text-center text-sm text-ink-dim">
              {models.length === 0
                ? "No kind-2003 events on the relays yet."
                : `No ${s.type === "dataset" ? "datasets" : "models"} match the current filters.`}
            </Card>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {slice.map((r) => (
              <ModelCard key={r.m.event.id} m={r.m} health={r.health} />
            ))}
          </div>

          {(results.length > 0 || feed.hasMore) && (
            <Pager
              page={page}
              pages={pages}
              per={s.per}
              total={results.length}
              hasMore={feed.hasMore}
              loadingOlder={feed.loadingOlder}
              onPage={(p) => update({ page: p }, false)}
              onPer={(n) => update({ per: n })}
              onLoadOlder={loadOlder}
            />
          )}
        </section>
      </div>
    </main>
  );
}

function FacetGroup({
  title,
  options,
  labels,
  selected,
  counts,
  onToggle,
  hint,
}: {
  title: string;
  options: string[];
  labels?: Record<string, string>;
  selected: string[];
  counts: Map<string, number>;
  onToggle: (v: string) => void;
  hint?: string;
}) {
  if (options.length === 0) return null;
  return (
    <fieldset>
      <legend className="text-xs font-semibold uppercase tracking-wide text-ink-faint mb-2" title={hint}>
        {title}
      </legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = selected.includes(o);
          const n = counts.get(o) ?? 0;
          return (
            <button
              key={o}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(o)}
              className={`rounded px-2 py-1 text-xs font-medium border transition-colors ${
                on
                  ? "border-primary text-primary bg-primary/10"
                  : n === 0
                    ? "border-edge text-ink-faint/60 hover:text-ink-dim"
                    : "border-edge text-ink-dim hover:text-ink"
              }`}
            >
              {labels?.[o] ?? o}
              <span className="ml-1 font-mono text-[10px] text-ink-faint">{n}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
