/**
 * Discover feed (PRD §5.2): REQ kinds:[2003] against configured relays,
 * Web-of-Trust follow filter over the persisted follow list, recency sort,
 * model cards.
 */
import { useMemo, useState } from "react";
import { useModelFeed } from "../lib/feed";
import { loadFollows, loadMutes } from "../lib/store";
import { Badge, Card, LoadingLine, Segmented, StatusDot } from "../components/ui";
import ModelCard from "../components/ModelCard";
import { truncPubkey } from "../lib/format";

type WotScope = "all" | "follows";

export default function Discover() {
  const { models, status, connectedRelays, error } = useModelFeed();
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
            Model publish events (NIP-35 kind-2003) straight from the relay pool —
            no central indexer.
          </p>
        </div>
        <div className="flex items-center gap-3">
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

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {visible.map((m) => (
          <ModelCard key={m.event.id} m={m} />
        ))}
      </div>

      {scope === "follows" && follows.length > 0 && (
        <div className="text-xs text-ink-faint font-mono">
          filtering to {follows.length} followed pubkey(s):{" "}
          {follows.map(truncPubkey).join(", ")}
        </div>
      )}
      <div className="flex items-center gap-2">
        <Badge tone="info">{visible.length} models</Badge>
      </div>
    </main>
  );
}