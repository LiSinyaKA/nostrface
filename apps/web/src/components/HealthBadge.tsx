/** Swarm-health + item-type badges (design-spec.md badge tokens). */
import type { ModelType } from "@openweights/core";
import type { ModelHealth } from "../lib/health";

const CLASS_TONE: Record<string, string> = {
  immortal: "bg-secondary text-bg",
  vulnerable: "bg-warn text-bg",
  endangered: "bg-danger text-bg",
};
const CLASS_OUTLINE: Record<string, string> = {
  immortal: "border-secondary/60 text-secondary",
  vulnerable: "border-warn/60 text-warn",
  endangered: "border-danger/60 text-danger",
};
const CLASS_ICON: Record<string, string> = {
  immortal: "●",
  vulnerable: "◐",
  endangered: "○",
};

/**
 * Trusted scrape → solid badge in the class colour.
 * Claimed (untrusted reporter or publisher self-report) → outlined + "claimed".
 * None → neutral "no swarm data".
 */
export function HealthBadge({ h, compact = false }: { h: ModelHealth; compact?: boolean }) {
  if (h.source === "none" || !h.health) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-semibold bg-edge text-ink-faint"
        title="no tracker-scrape report seen on the relays"
      >
        ? no swarm data
      </span>
    );
  }
  const label = `${CLASS_ICON[h.health]} ${h.health}`;
  if (h.source === "trusted") {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-semibold ${CLASS_TONE[h.health]}`}
        title={`tracker scrape signed by a followed reporter: ${h.seeders} seeders / ${h.leechers} leechers`}
      >
        {label}
        {!compact && <span className="font-mono font-normal">· {h.seeders}</span>}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-semibold ${CLASS_OUTLINE[h.health]}`}
      title="claimed: reported by a pubkey you don't follow (or self-reported by the publisher) — follow a scraper in Settings to trust its numbers"
    >
      {label}
      {!compact && <span className="font-mono font-normal">· {h.seeders}</span>}
      <span className="font-normal text-ink-faint">claimed</span>
    </span>
  );
}

export function TypeBadge({ type }: { type: ModelType }) {
  return type === "dataset" ? (
    <span className="inline-flex items-center rounded border border-primary/50 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-primary">
      dataset
    </span>
  ) : (
    <span className="inline-flex items-center rounded border border-edge px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-ink-dim">
      model
    </span>
  );
}
