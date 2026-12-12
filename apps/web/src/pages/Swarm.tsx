/**
 * Swarm (P2P slice): catalog survival at a glance.
 *
 * Health per item comes from kind-2005 tracker-scrape reports — trusted when
 * signed by a followed reporter, otherwise "claimed" (untrusted reporter or
 * the publisher's self-reported seeders tag). Classes follow OpenFace:
 * immortal ≥ 10 seeders, vulnerable 3–9, endangered < 3.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { HEALTH_THRESHOLDS } from "@openweights/core";
import { useModelFeed, useSwarmHealth } from "../lib/feed";
import { loadMutes } from "../lib/store";
import { healthBucket, resolveHealth, type HealthBucket } from "../lib/health";
import { Card, LoadingLine, Segmented, StatusDot } from "../components/ui";
import { HealthBadge, TypeBadge } from "../components/HealthBadge";
import { humanSize, truncHex } from "../lib/format";

type Scope = "all" | "trusted";

const BUCKET_STYLE: Record<HealthBucket, { bar: string; text: string; label: string; rule: string }> = {
  immortal: {
    bar: "bg-secondary",
    text: "text-secondary",
    label: "Immortal",
    rule: `≥ ${HEALTH_THRESHOLDS.immortal} seeders`,
  },
  vulnerable: {
    bar: "bg-warn",
    text: "text-warn",
    label: "Vulnerable",
    rule: `${HEALTH_THRESHOLDS.vulnerable}–${HEALTH_THRESHOLDS.immortal - 1} seeders`,
  },
  endangered: {
    bar: "bg-danger",
    text: "text-danger",
    label: "Endangered",
    rule: `< ${HEALTH_THRESHOLDS.vulnerable} seeders`,
  },
  unknown: {
    bar: "bg-ink-faint",
    text: "text-ink-dim",
    label: "Unknown",
    rule: "no scrape report",
  },
};

const BUCKETS: HealthBucket[] = ["immortal", "vulnerable", "endangered", "unknown"];

export default function Swarm() {
  const { models, status, connectedRelays, error } = useModelFeed();
  const { index, status: healthStatus } = useSwarmHealth();
  const [scope, setScope] = useState<Scope>("all");
  const [mutes] = useState<string[]>(() => loadMutes());

  const rows = useMemo(() => {
    const muteSet = new Set(mutes);
    // one row per infohash (newest event wins; the feed is newest-first)
    const seen = new Set<string>();
    const out = [];
    for (const m of models) {
      if (muteSet.has(m.event.pubkey)) continue;
      const k = m.infoHashHex.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      let health = resolveHealth(m, index);
      if (scope === "trusted" && health.source !== "trusted") {
        health = { ...health, source: "none", health: null, seeders: 0, leechers: 0 };
      }
      out.push({ m, health, bucket: healthBucket(health) });
    }
    return out;
  }, [models, index, mutes, scope]);

  const stats = useMemo(() => {
    const counts: Record<HealthBucket, number> = { immortal: 0, vulnerable: 0, endangered: 0, unknown: 0 };
    let bytes = 0;
    let seeders = 0;
    let leechers = 0;
    let trusted = 0;
    let claimed = 0;
    let models = 0;
    let datasets = 0;
    for (const r of rows) {
      counts[r.bucket] += 1;
      bytes += r.m.totalSize;
      seeders += r.health.seeders;
      leechers += r.health.leechers;
      if (r.health.source === "trusted") trusted += 1;
      if (r.health.source === "claimed") claimed += 1;
      if (r.m.type === "dataset") datasets += 1;
      else models += 1;
    }
    return { counts, bytes, seeders, leechers, trusted, claimed, models, datasets };
  }, [rows]);

  // Most endangered: known-endangered first (fewest seeders, then most bytes at
  // risk), then items nobody has scraped yet.
  const endangered = useMemo(
    () =>
      rows
        .filter((r) => r.bucket === "endangered" || r.bucket === "unknown")
        .sort(
          (a, b) =>
            Number(a.bucket === "unknown") - Number(b.bucket === "unknown") ||
            a.health.seeders - b.health.seeders ||
            b.m.totalSize - a.m.totalSize,
        )
        .slice(0, 10),
    [rows],
  );

  const total = rows.length;
  const dot = status === "open" ? "online" : status === "error" ? "offline" : "connecting";

  return (
    <main className="mx-auto max-w-6xl px-6 py-8 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Swarm</h1>
          <p className="text-sm text-ink-dim mt-1">
            Catalog survival from signed tracker-scrape reports (kind 2005). Trusted
            numbers come from reporters you follow.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-2 font-mono text-xs text-ink-dim">
            <StatusDot state={dot} />
            {connectedRelays} relay{connectedRelays === 1 ? "" : "s"} · {index.reports} scrape report
            {index.reports === 1 ? "" : "s"}
          </span>
          <Segmented<Scope>
            value={scope}
            onChange={setScope}
            options={[
              { value: "all", label: "Trusted + claimed" },
              { value: "trusted", label: "Trusted only" },
            ]}
          />
        </div>
      </div>

      {(status === "connecting" || healthStatus === "connecting") && models.length === 0 && (
        <LoadingLine text="querying relays..." />
      )}
      {error && (
        <Card className="p-4 text-sm text-danger border-danger/40 font-mono break-all">{error}</Card>
      )}

      {/* Global stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Items"
          value={String(total)}
          sub={`${stats.models} models · ${stats.datasets} datasets`}
        />
        <StatCard label="Total size" value={humanSize(stats.bytes)} sub="payload across the catalog" />
        <StatCard
          label="Live seeders"
          value={String(stats.seeders)}
          tone="text-secondary"
          sub={`${stats.trusted} trusted · ${stats.claimed} claimed`}
        />
        <StatCard label="Live leechers" value={String(stats.leechers)} tone="text-warn" sub="from latest scrapes" />
      </div>

      {/* Survival breakdown */}
      <Card className="p-5 space-y-4">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Survival breakdown</h2>
        <div className="flex h-3 w-full overflow-hidden rounded-full bg-edge" aria-hidden>
          {BUCKETS.map((b) =>
            stats.counts[b] > 0 ? (
              <div
                key={b}
                className={BUCKET_STYLE[b].bar}
                style={{ width: `${(stats.counts[b] / Math.max(1, total)) * 100}%` }}
              />
            ) : null,
          )}
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {BUCKETS.map((b) => (
            <Link
              key={b}
              to={`/search?health=${b}`}
              className="rounded-lg border border-edge bg-bg px-4 py-3 hover:border-ink-faint transition-colors"
            >
              <div className="flex items-baseline justify-between">
                <span className={`font-display text-3xl font-bold ${BUCKET_STYLE[b].text}`}>
                  {stats.counts[b]}
                </span>
                <span className="font-mono text-[11px] text-ink-faint">
                  {total > 0 ? Math.round((stats.counts[b] / total) * 100) : 0}%
                </span>
              </div>
              <div className="text-sm font-semibold mt-1">{BUCKET_STYLE[b].label}</div>
              <div className="font-mono text-[11px] text-ink-faint">{BUCKET_STYLE[b].rule}</div>
            </Link>
          ))}
        </div>
      </Card>

      {/* Most endangered */}
      <Card className="p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
            Most endangered
          </h2>
          <Link to="/search?health=endangered&sort=largest" className="text-xs text-primary hover:underline">
            see all →
          </Link>
        </div>
        {endangered.length === 0 ? (
          <p className="text-sm text-ink-dim">
            {total === 0 ? "No items on the relays yet." : "Nothing endangered — every item has ≥ 3 seeders."}
          </p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-ink-faint">
              <tr>
                <th className="py-1 pr-3 font-medium">item</th>
                <th className="py-1 pr-3 font-medium">health</th>
                <th className="py-1 pr-3 font-medium text-right">seeders</th>
                <th className="py-1 pr-3 font-medium text-right">size</th>
                <th className="py-1 font-medium">infohash</th>
              </tr>
            </thead>
            <tbody>
              {endangered.map((r) => (
                <tr key={r.m.infoHashHex} className="border-t border-edge">
                  <td className="py-2 pr-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <TypeBadge type={r.m.type} />
                      <Link
                        to={`/model/${r.m.infoHashHex}`}
                        className="font-semibold hover:text-primary truncate"
                      >
                        {r.m.title}
                      </Link>
                    </div>
                    <div className="font-mono text-[11px] text-ink-dim">{r.m.modelId}</div>
                  </td>
                  <td className="py-2 pr-3">
                    <HealthBadge h={r.health} compact />
                  </td>
                  <td className="py-2 pr-3 text-right font-mono text-xs">
                    {r.health.source === "none" ? "—" : r.health.seeders}
                  </td>
                  <td className="py-2 pr-3 text-right font-mono text-xs whitespace-nowrap">
                    {humanSize(r.m.totalSize)}
                  </td>
                  <td className="py-2 font-mono text-[11px] text-ink-faint">
                    {truncHex(r.m.infoHashHex, 8, 6)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="text-[11px] text-ink-faint">
          Seed an endangered item with <code className="font-mono text-ink-dim">ow download &lt;id&gt; --seed</code>{" "}
          (the copy button is on each detail page).
        </p>
      </Card>
    </main>
  );
}

function StatCard({
  label,
  value,
  sub,
  tone = "text-ink",
}: {
  label: string;
  value: string;
  sub: string;
  tone?: string;
}) {
  return (
    <Card className="p-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-ink-faint">{label}</div>
      <div className={`font-display text-3xl font-bold mt-1 ${tone}`}>{value}</div>
      <div className="font-mono text-[11px] text-ink-faint mt-1">{sub}</div>
    </Card>
  );
}
