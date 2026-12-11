/** Model card (design-spec.md §Discover): title, modelId, badges, chips, infohash. */
import { Link } from "react-router-dom";
import type { ParsedModelEvent } from "@openweights/core";
import { createMagnet, swarmStatsFor } from "@openweights/core";
import { Badge, Card, Chip } from "./ui";
import { truncHex } from "../lib/format";

export const ellipsis = "overflow-hidden text-ellipsis whitespace-nowrap";

export function magnetFor(m: ParsedModelEvent): string {
  try {
    return createMagnet({
      infoHashHex: m.infoHashHex,
      name: m.modelId,
      webSeeds: m.webSeeds.length > 0 ? m.webSeeds : undefined,
    });
  } catch {
    return `magnet:?xt=urn:btih:${m.infoHashHex}`;
  }
}

export default function ModelCard({ m }: { m: ParsedModelEvent }) {
  const verified = m.files.length > 0 && m.files.every((f) => Boolean(f.sha256));
  const magnet = magnetFor(m);
  const swarm = swarmStatsFor(m.event);
  return (
    <Card className="p-4 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link
            to={`/model/${m.infoHashHex}`}
            className={`font-display text-base font-semibold text-ink hover:text-primary ${ellipsis} block`}
          >
            {m.title}
          </Link>
          <div className={`font-mono text-xs text-ink-dim ${ellipsis}`}>
            {m.modelId}
          </div>
        </div>
        {verified ? (
          <Badge tone="verified">✓ verified</Badge>
        ) : (
          <Badge tone="unverified">unverified</Badge>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {m.license && <Chip>{m.license}</Chip>}
        {m.quantization && <Chip>{m.quantization}</Chip>}
        {m.params && <Chip>{m.params}</Chip>}
        {m.architecture && <Chip>{m.architecture}</Chip>}
      </div>

      <div className="font-mono text-[11px] text-ink-faint break-all">
        btih:{truncHex(m.infoHashHex, 12, 8)}
      </div>

      {swarm && (
        <div className="flex items-center gap-3 font-mono text-[11px]">
          <span className="text-secondary" title="reported seeders">
            ▲ {swarm.seeders} seed
          </span>
          <span className="text-warn" title="reported leechers">
            ▼ {swarm.leechers} leech
          </span>
        </div>
      )}

      <div className="flex gap-2">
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