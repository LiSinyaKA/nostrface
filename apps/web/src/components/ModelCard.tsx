/** Model/dataset card (design-spec.md §Discover): title, id, type, health, chips, infohash. */
import { Link } from "react-router-dom";
import type { ParsedModelEvent } from "@openweights/core";
import { createMagnet } from "@openweights/core";
import { Badge, Card, Chip } from "./ui";
import { HealthBadge, TypeBadge } from "./HealthBadge";
import { humanSize, truncHex } from "../lib/format";
import { NO_HEALTH, type ModelHealth } from "../lib/health";

export const ellipsis = "overflow-hidden text-ellipsis whitespace-nowrap";

/** Magnet with v1 + (when published) v2 infohash, trackers and BEP-19 web seeds.
 *  Flat (HF resolve-layout) seeds are left out: BEP-19 clients would misread them. */
export function magnetFor(m: ParsedModelEvent): string {
  const bep19 = (m.webSeedEntries ?? []).filter((w) => !w.flat).map((w) => w.url);
  try {
    return createMagnet({
      infoHashHex: /^[0-9a-f]{40}$/i.test(m.infoHashHex) ? m.infoHashHex : undefined,
      infoHashV2Hex: m.infoHashV2,
      name: m.modelId,
      trackers: m.trackers?.length ? m.trackers : undefined,
      webSeeds: bep19.length > 0 ? bep19 : undefined,
      length: m.totalSize > 0 ? m.totalSize : undefined,
    });
  } catch {
    return `magnet:?xt=urn:btih:${m.infoHashHex}`;
  }
}

export default function ModelCard({
  m,
  health = NO_HEALTH,
}: {
  m: ParsedModelEvent;
  health?: ModelHealth;
}) {
  const verified = m.files.length > 0 && m.files.every((f) => Boolean(f.sha256));
  const magnet = magnetFor(m);
  return (
    <Card className="p-4 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <TypeBadge type={m.type} />
            <Link
              to={`/model/${m.infoHashHex}`}
              className={`font-display text-base font-semibold text-ink hover:text-primary ${ellipsis} block`}
            >
              {m.title}
            </Link>
          </div>
          <div className={`font-mono text-xs text-ink-dim ${ellipsis} mt-0.5`}>{m.modelId}</div>
        </div>
        <span className="shrink-0 whitespace-nowrap">
          {verified ? (
            <Badge tone="verified">✓ verified</Badge>
          ) : (
            <Badge tone="unverified">unverified</Badge>
          )}
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {m.totalSize > 0 && <Chip>{humanSize(m.totalSize)}</Chip>}
        {m.formats.map((f) => (
          <Chip key={f}>{f}</Chip>
        ))}
        {m.license && <Chip>{m.license}</Chip>}
        {m.quantization && <Chip>{m.quantization}</Chip>}
        {m.params && <Chip>{m.params}</Chip>}
        {m.architecture && <Chip>{m.architecture}</Chip>}
      </div>

      <div className="flex items-center justify-between gap-2 flex-wrap">
        <HealthBadge h={health} />
        {health.source !== "none" && (
          <div className="flex items-center gap-3 font-mono text-[11px]">
            <span className="text-secondary" title="seeders">
              ▲ {health.seeders} seed
            </span>
            <span className="text-warn" title="leechers">
              ▼ {health.leechers} leech
            </span>
          </div>
        )}
      </div>

      <div className="font-mono text-[11px] text-ink-faint break-all">
        btih:{truncHex(m.infoHashHex, 12, 8)}
        {m.infoHashV2 && <span className="ml-2">btmh:{truncHex(m.infoHashV2, 8, 6)}</span>}
      </div>

      <div className="flex gap-2 mt-auto">
        <a
          href={magnet}
          className="inline-flex items-center rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-bg hover:bg-cyan-300"
        >
          Download magnet
        </a>
        <Link
          to={`/model/${m.infoHashHex}`}
          className="inline-flex items-center rounded-lg border border-edge px-4 py-2 text-xs font-semibold text-ink hover:bg-edge"
        >
          Details
        </Link>
      </div>
    </Card>
  );
}
