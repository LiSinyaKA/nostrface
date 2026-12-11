/**
 * Model detail (PRD §5.2/§6): all parsed kind-2003 fields, file list with
 * human sizes, published SHA-256 list, verification-status badges, copy-magnet
 * and open-in-torrent-client actions, nostr event panel.
 */
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  parseModelEvent,
  type ParsedModelEvent,
} from "@openweights/core";
import { getCachedModel, useModelFeed } from "../lib/feed";
import { magnetFor } from "../components/ModelCard";
import { Badge, Button, Card, Chip, MonoInput } from "../components/ui";
import { humanSize, truncHex, truncPubkey } from "../lib/format";

function resolveFromCacheOrQuery(infoHash: string): ParsedModelEvent | null {
  const cached = getCachedModel(infoHash);
  if (cached) return cached;
  return null;
}

export default function ModelDetail() {
  const { infohash = "" } = useParams();
  const [copied, setCopied] = useState<string | null>(null);
  const [resolved, setResolved] = useState<ParsedModelEvent | null>(null);

  // Fast path: event already cached by a Discover/Search feed.
  useEffect(() => {
    setResolved(resolveFromCacheOrQuery(infohash));
  }, [infohash]);

  // Fallback: query the relays narrowed by the x (infohash) tag.
  const { models, status } = useModelFeed(
    resolved ? undefined : { tagFilter: { x: [infohash.toLowerCase()] } },
  );
  useEffect(() => {
    if (!resolved && models.length > 0) setResolved(models[0]);
  }, [models, resolved]);

  if (!resolved) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-10">
        <Card className="p-8 text-center text-sm text-ink-dim font-mono">
          {status === "connecting"
            ? "querying relays for this infohash..."
            : status === "error"
              ? "no relay reachable — open Settings and add a relay"
              : `no kind-2003 event found for ${infohash}`}
        </Card>
        <Link to="/" className="text-primary text-sm hover:underline mt-4 inline-block">
          ← back to Discover
        </Link>
      </main>
    );
  }

  const m = resolved;
  const magnet = magnetFor(m);
  const shaCount = m.files.filter((f) => f.sha256).length;
  const allHashed = m.files.length > 0 && shaCount === m.files.length;

  const copy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      /* clipboard denied */
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-6 py-8 space-y-6">
      <div>
        <Link to="/" className="text-sm text-ink-dim hover:text-primary">
          ← Discover
        </Link>
        <div className="mt-2 flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="font-display text-3xl font-bold">{m.title}</h1>
            <div className="font-mono text-sm text-ink-dim mt-1">{m.modelId}</div>
          </div>
          {allHashed ? (
            <Badge tone="verified">✓ hashes published</Badge>
          ) : (
            <Badge tone="unverified">unverified — {shaCount}/{m.files.length} files hashed</Badge>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <a
          href={magnet}
          className="inline-flex items-center rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-bg hover:bg-cyan-300"
        >
          Download magnet
        </a>
        <Button variant="secondary" onClick={() => copy("magnet", magnet)}>
          {copied === "magnet" ? "Copied!" : "Copy magnet"}
        </Button>
        <a
          href={magnet}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center rounded-lg border border-edge px-5 py-2.5 text-sm font-semibold text-ink hover:bg-edge"
        >
          Open in torrent client
        </a>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-5 space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
            Metadata
          </h2>
          <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="text-ink-faint">license</dt>
            <dd>{m.license ?? "—"}</dd>
            <dt className="text-ink-faint">architecture</dt>
            <dd>{m.architecture ?? "—"}</dd>
            <dt className="text-ink-faint">quantization</dt>
            <dd>{m.quantization ?? "—"}</dd>
            <dt className="text-ink-faint">params</dt>
            <dd>{m.params ?? "—"}</dd>
            <dt className="text-ink-faint">categories</dt>
            <dd className="flex flex-wrap gap-1">
              {m.categories.length > 0
                ? m.categories.map((c) => <Chip key={c}>{c}</Chip>)
                : "—"}
            </dd>
            {m.webSeeds.length > 0 && (
              <>
                <dt className="text-ink-faint">webseeds</dt>
                <dd className="font-mono text-xs break-all space-y-1">
                  {m.webSeeds.map((u) => (
                    <div key={u}>{u}</div>
                  ))}
                </dd>
              </>
            )}
          </dl>
          {m.description && (
            <p className="text-sm text-ink-dim whitespace-pre-wrap">{m.description}</p>
          )}
        </Card>

        <Card className="p-5 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
            Nostr event
          </h2>
          <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 font-mono text-xs">
            <dt className="text-ink-faint">kind</dt>
            <dd>{m.event.kind}</dd>
            <dt className="text-ink-faint">event id</dt>
            <dd className="break-all">{m.event.id}</dd>
            <dt className="text-ink-faint">publisher</dt>
            <dd className="break-all" title={m.event.pubkey}>
              {truncPubkey(m.event.pubkey)}
            </dd>
            <dt className="text-ink-faint">signature</dt>
            <dd className="break-all" title={m.event.sig}>
              {truncHex(m.event.sig, 12, 8)}
            </dd>
            <dt className="text-ink-faint">created</dt>
            <dd>{new Date(m.event.created_at * 1000).toISOString()}</dd>
          </dl>
        </Card>
      </div>

      <Card className="p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
          Files ({m.files.length}) · published SHA-256
        </h2>
        {m.files.length === 0 ? (
          <p className="text-sm text-ink-dim">No file entries in this event.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-ink-faint">
              <tr>
                <th className="py-1 pr-3 font-medium">name</th>
                <th className="py-1 pr-3 font-medium">size</th>
                <th className="py-1 pr-3 font-medium">sha256</th>
                <th className="py-1 font-medium">status</th>
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              {m.files.map((f) => (
                <tr key={f.name} className="border-t border-edge">
                  <td className="py-2 pr-3 break-all">{f.name}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">{humanSize(f.size)}</td>
                  <td className="py-2 pr-3 break-all">
                    {f.sha256 ?? <span className="text-ink-faint">not published</span>}
                  </td>
                  <td className="py-2">
                    {f.sha256 ? (
                      <span className="text-secondary">✓ published — verify after download</span>
                    ) : (
                      <span className="text-warn">⚠ no hash</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="text-[11px] text-ink-faint">
          SHA-256 values are the publisher's declared file hashes. Full byte-level
          verification happens when you download the torrent (webseed download in
          the CLI verifies each file against these hashes).
        </p>
      </Card>

      <div className="flex flex-wrap gap-2 items-center">
        <MonoInput readOnly value={m.infoHashHex} className="max-w-md" aria-label="infohash" />
        <Button variant="ghost" onClick={() => copy("hash", m.infoHashHex)}>
          {copied === "hash" ? "Copied!" : "Copy infohash"}
        </Button>
      </div>
    </main>
  );
}