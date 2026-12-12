/**
 * Discover feed (PRD §5.2): REQ kinds:[2003] against configured relays,
 * Web-of-Trust follow filter over the persisted follow list, recency sort,
 * Models | Datasets tabs (URL `?type=`), cards with swarm-health badges,
 * 25-per-page client-side pagination with a relay `until` cursor for older.
 */
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { ModelType } from "@openweights/core";
import { useModelFeed, useSwarmHealth } from "../lib/feed";
import { resolveHealth } from "../lib/health";
import { paginate } from "../lib/facets";
import Pager from "../components/Pager";
import { loadFollows, loadMutes } from "../lib/store";
import { Badge, Card, LoadingLine, Segmented, StatusDot } from "../components/ui";
import ModelCard from "../components/ModelCard";
import { truncPubkey } from "../lib/format";

type WotScope = "all" | "follows";

export default function Discover() {
  const feed = useModelFeed();
  const { models, status, connectedRelays, error } = feed;
  const { index } = useSwarmHealth();
  const [params, setParams] = useSearchParams();
  const type: ModelType = params.get("type") === "dataset" ? "dataset" : "model";
  const pageParam = Math.max(1, Number(params.get("page")) || 1);
  const setNav = (t: ModelType, p: number) => {
    const next = new URLSearchParams();
    if (t !== "model") next.set("type", t);
    if (p > 1) next.set("page", String(p));
    setParams(next, { replace: true });
  };
  const [scope, setScope] = useState<WotScope>("all");
  const [follows] = useState<string[]>(() => loadFollows());
  const [mutes] = useState<string[]>(() => loadMutes());

  const visible = useMemo(() => {
    const muteSet = new Set(mutes);
    let list = models.filter((m) => !muteSet.has(m.event.pubkey));
    if (scope === "follows") {
      const set = new Set(follows);
      list = list.filter((m) => set.has(m.event.pubkey));
    }
    return list;
  }, [models, scope, follows, mutes]);
  const typeCounts = useMemo(() => {
    const c = { model: 0, dataset: 0 };
    for (const m of visible) c[m.type] += 1;
    return c;
  }, [visible]);
  const ofType = useMemo(() => visible.filter((m) => m.type === type), [visible, type]);
  const PER = 25;
  const { slice, pages, page } = paginate(ofType, PER, pageParam);
  // advance a page after a relay `until` fetch only if results spill over
  const [advanceFrom, setAdvanceFrom] = useState<number | null>(null);
  useEffect(() => {
    if (advanceFrom === null) return;
    if (ofType.length > advanceFrom * PER) setNav(type, advanceFrom + 1);
    setAdvanceFrom(null);
  }, [ofType]); // eslint-disable-line react-hooks/exhaustive-deps

  const dot =
    status === "open"
      ? "online"
      : status === "degraded"
        ? "connecting"
        : status === "error"
          ? "offline"
          : "connecting";

  return (
    <main className="mx-auto max-w-6xl px-6 py-8 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Discover</h1>
          <p className="text-sm text-ink-dim mt-1">
            Model and dataset publish events (NIP-35 kind-2003) straight from the
            relay pool — no central indexer.
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <Segmented<ModelType>
            value={type}
            onChange={(t) => setNav(t, 1)}
            options={[
              { value: "model", label: `Models (${typeCounts.model})` },
              { value: "dataset", label: `Datasets (${typeCounts.dataset})` },
            ]}
          />
          <span className="flex items-center gap-2 font-mono text-xs text-ink-dim">
            <StatusDot state={dot as any} />
            {connectedRelays} relay{connectedRelays === 1 ? "" : "s"}
          </span>
          <Segmented<WotScope>
            value={scope}
            onChange={setScope}
            options={[
              { value: "all", label: "All" },
              { value: "follows", label: "Follows (WoT)" },
            ]}
          />
        </div>
      </div>

      {scope === "follows" && follows.length === 0 && (
        <Card className="p-4 text-sm text-warn border-warn/40">
          Your follow list is empty — add npubs in Settings to use the Web-of-Trust
          filter.
        </Card>
      )}

      {(status === "connecting" || status === "degraded") && models.length === 0 && (
        <LoadingLine text="querying relays..." />
      )}
      {error && (
        <Card className="p-4 text-sm text-danger border-danger/40 font-mono break-all">
          {error}
        </Card>
      )}

      {status !== "error" && models.length === 0 && !error && (
        <Card className="p-8 text-center text-sm text-ink-dim">
          No kind-2003 events on the configured relays yet. Publish a model or add
          more relays in Settings.
        </Card>
      )}

      {scope === "follows" && follows.length > 0 && visible.length === 0 && (
        <Card className="p-6 text-center text-sm text-ink-dim">
          No events from the {follows.length} pubkey(s) you follow.
        </Card>
      )}

      {visible.length > 0 && ofType.length === 0 && (
        <Card className="p-6 text-center text-sm text-ink-dim">
          No {type === "dataset" ? "datasets" : "models"} on the relays yet.
        </Card>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {slice.map((m) => (
          <ModelCard key={m.event.id} m={m} health={resolveHealth(m, index)} />
        ))}
      </div>

      {(ofType.length > PER || feed.hasMore) && (
        <Pager
          page={page}
          pages={pages}
          per={PER}
          total={ofType.length}
          hasMore={feed.hasMore}
          loadingOlder={feed.loadingOlder}
          onPage={(p) => setNav(type, p)}
          onLoadOlder={async () => {
            if ((await feed.loadOlder()) > 0) setAdvanceFrom(page);
          }}
        />
      )}

      {scope === "follows" && follows.length > 0 && (
        <div className="text-xs text-ink-faint font-mono">
          filtering to {follows.length} followed pubkey(s):{" "}
          {follows.map(truncPubkey).join(", ")}
        </div>
      )}
      <div className="flex items-center gap-2">
        <Badge tone="info">
          {ofType.length} {type === "dataset" ? "datasets" : "models"}
        </Badge>
      </div>
    </main>
  );
}