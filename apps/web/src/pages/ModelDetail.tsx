/**
 * Model detail (PRD §5.2/§5.4/§6): all parsed kind-2003 fields, file list,
 * verification badges, trust badge row, comments thread (kind 2004), seeding
 * status (kind 2005), zap/lightning address, report (kind 1984) + mute.
 * P2P slice: type badge, swarm health (trusted vs claimed tracker scrapes),
 * v1 + v2 infohashes, trackers, revision + upstream link, flat vs BEP-19
 * web seeds, and a copyable `ow download … --seed` command.
 */
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  parseModelEvent,
  classifyTrust,
  REPORT_TYPES,
  type ParsedModelEvent,
} from "@openweights/core";
import {
  getCachedModel,
  useModelFeed,
  useComments,
  useSeedingStatus,
  useSwarmHealth,
  postComment,
  publishSeedingStatus,
  publishReport,
  fetchPublisherLightning,
  type PublisherLightning,
} from "../lib/feed";
import { loadFollows, loadMutes, saveMutes } from "../lib/store";
import { magnetFor } from "../components/ModelCard";
import { Badge, Button, Card, Chip, MonoInput } from "../components/ui";
import { HealthBadge, TypeBadge } from "../components/HealthBadge";
import { resolveHealth } from "../lib/health";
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

  // Fallback: query the relays narrowed by the the x (infohash) tag.
  const { models, status } = useModelFeed(
    resolved ? undefined : { tagFilter: { x: [infohash.toLowerCase()] } },
  );
  useEffect(() => {
    if (!resolved && models.length > 0) setResolved(models[0]);
  }, [models, resolved]);

  // Trust classification (PRD §6).
  const follows = loadFollows();
  const trust = resolved
    ? classifyTrust({
        event: resolved.event,
        followed: follows.includes(resolved.event.pubkey),
        hashesPublished:
          resolved.files.length > 0 && resolved.files.every((f) => Boolean(f.sha256)),
      })
    : null;

  // Comments (kind 2004) + seeding status (kind 2005).
  const { comments } = useComments(resolved?.event.id ?? "");
  const { statuses } = useSeedingStatus(resolved?.infoHashHex ?? "");
  const { index: healthIndex } = useSwarmHealth();

  // Publisher lightning address (kind 0 profile → lud16).
  const [lightning, setLightning] = useState<PublisherLightning | null>(null);
  useEffect(() => {
    if (!resolved) return;
    let cancelled = false;
    fetchPublisherLightning(resolved.event.pubkey).then((l) => {
      if (!cancelled) setLightning(l);
    });
    return () => {
      cancelled = true;
    };
  }, [resolved]);

  // Comment composer.
  const [commentText, setCommentText] = useState("");
  const [posting, setPosting] = useState(false);
  const [postMsg, setPostMsg] = useState<string | null>(null);
  const submitComment = async () => {
    if (!resolved || !commentText.trim()) return;
    setPosting(true);
    setPostMsg(null);
    try {
      const res = await postComment({
        rootEventId: resolved.event.id,
        modelAddress: resolved.modelId,
        publisherPubkey: resolved.event.pubkey,
        content: commentText.trim(),
      });
      setPostMsg(
        res.accepted
          ? "comment published"
          : "comment published — some relays rejected it",
      );
      setCommentText("");
    } catch (err) {
      setPostMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setPosting(false);
    }
  };

  // "I'm seeding this" (kind 2005).
  const [seedingMsg, setSeedingMsg] = useState<string | null>(null);
  const seedThis = async () => {
    if (!resolved) return;
    setSeedingMsg(null);
    try {
      const res = await publishSeedingStatus({
        infoHashHex: resolved.infoHashHex,
        modelId: resolved.modelId,
        note: "I'm seeding this",
      });
      setSeedingMsg(
        res.accepted
          ? "seeding status published"
          : "published — some relays rejected it",
      );
    } catch (err) {
      setSeedingMsg(err instanceof Error ? err.message : String(err));
    }
  };

  // Report (kind 1984) + mute publisher.
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const report = async (reportType: string) => {
    if (!resolved) return;
    setActionMsg(null);
    try {
      const res = await publishReport({
        reportType,
        eventId: resolved.event.id,
        targetPubkey: resolved.event.pubkey,
        infoHashHex: resolved.infoHashHex,
      });
      setActionMsg(
        res.accepted
          ? `report (${reportType}) published`
          : "report published — some relays rejected it",
      );
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : String(err));
    }
  };
  const mutePublisher = () => {
    if (!resolved) return;
    const pk = resolved.event.pubkey;
    const mutes = loadMutes();
    if (!mutes.includes(pk)) {
      saveMutes([...mutes, pk]);
      setActionMsg(`publisher muted (${mutes.length + 1} total)`);
    } else {
      setActionMsg("publisher already muted");
    }
  };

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
  const health = resolveHealth(m, healthIndex);
  const flatSeeds = m.webSeedEntries.filter((w) => w.flat);
  const bep19Seeds = m.webSeedEntries.filter((w) => !w.flat);
  const downloadCmd = `ow download ${m.modelId}${m.revision ? ` --revision ${m.revision}` : ""} --seed`;
  const upstreamRevUrl =
    m.upstream && m.revision && /huggingface\.co\//.test(m.upstream)
      ? `${m.upstream.replace(/\/+$/, "")}/tree/${m.revision}`
      : null;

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
            <div className="flex items-center gap-3">
              <TypeBadge type={m.type} />
              <h1 className="font-display text-3xl font-bold">{m.title}</h1>
            </div>
            <div className="font-mono text-sm text-ink-dim mt-1">{m.modelId}</div>
          </div>
          {allHashed ? (
            <Badge tone="verified">✓ hashes published</Badge>
          ) : (
            <Badge tone="unverified">unverified — {shaCount}/{m.files.length} files hashed</Badge>
          )}
        </div>

        {/* Trust badge row (PRD §6) */}
        {trust && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {trust.signatureValid ? (
              <Badge tone="verified">✓ signature valid</Badge>
            ) : (
              <Badge tone="unverified">✗ signature invalid</Badge>
            )}
            {trust.followed ? (
              <Badge tone="verified">followed</Badge>
            ) : (
              <Badge tone="info">not followed</Badge>
            )}
            {trust.level === "low-trust" && (
              <Badge tone="unverified">⚠ low trust</Badge>
            )}
            {trust.warnings.map((w) => (
              <span
                key={w}
                className="text-[11px] text-warn font-mono"
                title={w}
              >
                {w}
              </span>
            ))}
          </div>
        )}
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
        <Button variant="ghost" onClick={seedThis}>
          I'm seeding this
        </Button>
      </div>

      {/* CLI download + seed */}
      <div className="flex items-center gap-2 flex-wrap">
        <code className="flex-1 min-w-0 rounded-lg border border-edge bg-surface px-4 py-2.5 font-mono text-xs text-secondary break-all">
          $ {downloadCmd}
        </code>
        <Button variant="secondary" onClick={() => copy("cmd", downloadCmd)}>
          {copied === "cmd" ? "Copied!" : "Copy command"}
        </Button>
      </div>

      {/* Swarm health (kind 2005 tracker scrapes) */}
      <Card className="p-5 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
            Swarm health
          </h2>
          <HealthBadge h={health} />
        </div>
        {health.source === "none" ? (
          <p className="text-sm text-ink-dim">
            No tracker-scrape report (kind 2005, source=tracker-scrape) for this
            infohash yet. Run a scraper and publish its report, or follow a
            pubkey that does.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-3">
              <Stat label="seeders" value={health.seeders} tone="text-secondary" />
              <Stat label="leechers" value={health.leechers} tone="text-warn" />
              <Stat label="completed" value={health.completed ?? "—"} tone="text-ink" />
            </div>
            <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1.5 font-mono text-xs">
              <dt className="text-ink-faint">source</dt>
              <dd className={health.source === "trusted" ? "text-secondary" : "text-warn"}>
                {health.source === "trusted"
                  ? "trusted — scrape signed by a followed reporter"
                  : health.scrapedAt
                    ? "claimed — scrape signed by a pubkey you don't follow"
                    : "claimed — self-reported by the publisher"}
              </dd>
              {health.reporter && (
                <>
                  <dt className="text-ink-faint">reporter</dt>
                  <dd title={health.reporter}>{truncPubkey(health.reporter)}</dd>
                </>
              )}
              {health.scrapedAt && (
                <>
                  <dt className="text-ink-faint">scraped</dt>
                  <dd>{new Date(health.scrapedAt * 1000).toISOString()}</dd>
                </>
              )}
              {health.trackers.length > 0 && (
                <>
                  <dt className="text-ink-faint">answered by</dt>
                  <dd className="break-all space-y-0.5">
                    {health.trackers.map((t) => (
                      <div key={t}>{t}</div>
                    ))}
                  </dd>
                </>
              )}
            </dl>
          </>
        )}
      </Card>

      {/* Zap / lightning address */}
      {lightning?.lud16 && (
        <Card className="p-4 flex items-center gap-3 flex-wrap">
          <span className="text-xs text-ink-faint uppercase tracking-wide">
            Zap publisher
          </span>
          <a
            href={`lightning:${lightning.lud16}`}
            className="font-mono text-sm text-primary hover:underline"
          >
            {lightning.lud16}
          </a>
          <Button variant="ghost" onClick={() => copy("lud16", lightning.lud16!)}>
            {copied === "lud16" ? "Copied!" : "Copy lightning address"}
          </Button>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-5 space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
            Metadata
          </h2>
          <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="text-ink-faint">type</dt>
            <dd>{m.type}</dd>
            <dt className="text-ink-faint">total size</dt>
            <dd>{m.totalSize > 0 ? humanSize(m.totalSize) : "—"}</dd>
            <dt className="text-ink-faint">formats</dt>
            <dd className="flex flex-wrap gap-1">
              {m.formats.length > 0 ? m.formats.map((f) => <Chip key={f}>{f}</Chip>) : "—"}
            </dd>
            <dt className="text-ink-faint">revision</dt>
            <dd className="font-mono text-xs break-all">
              {m.revision ? (
                upstreamRevUrl ? (
                  <a href={upstreamRevUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                    {m.revision}
                  </a>
                ) : (
                  m.revision
                )
              ) : (
                "—"
              )}
            </dd>
            <dt className="text-ink-faint">upstream</dt>
            <dd className="font-mono text-xs break-all">
              {m.upstream && /^https?:\/\//.test(m.upstream) ? (
                <a href={m.upstream} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                  {m.upstream} ↗
                </a>
              ) : (
                m.upstream ?? "—"
              )}
            </dd>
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

      {/* Torrent: infohashes, trackers, web seeds */}
      <Card className="p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
          Torrent {m.infoHashV2 ? "· hybrid v1+v2 (BEP-52)" : "· v1"}
        </h2>
        <dl className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-2 font-mono text-xs">
          <dt className="text-ink-faint">v1 infohash</dt>
          <dd className="break-all">{m.infoHashHex}</dd>
          <dt className="text-ink-faint">v2 infohash</dt>
          <dd className="break-all">
            {m.infoHashV2 ?? <span className="text-ink-faint">not published (v1-only torrent)</span>}
          </dd>
          <dt className="text-ink-faint">trackers ({m.trackers.length})</dt>
          <dd className="break-all space-y-0.5">
            {m.trackers.length > 0 ? (
              m.trackers.map((t) => <div key={t}>{t}</div>)
            ) : (
              <span className="text-ink-faint">none — DHT / web seeds only</span>
            )}
          </dd>
          <dt className="text-ink-faint">BEP-19 seeds ({bep19Seeds.length})</dt>
          <dd className="break-all space-y-0.5">
            {bep19Seeds.length > 0 ? (
              bep19Seeds.map((w) => <div key={w.url}>{w.url}</div>)
            ) : (
              <span className="text-ink-faint">—</span>
            )}
          </dd>
          <dt className="text-ink-faint">flat seeds ({flatSeeds.length})</dt>
          <dd className="break-all space-y-0.5">
            {flatSeeds.length > 0 ? (
              flatSeeds.map((w) => (
                <div key={w.url} title="base + file path (HF resolve layout); used by `ow download`, not put in the magnet">
                  {w.url}
                </div>
              ))
            ) : (
              <span className="text-ink-faint">—</span>
            )}
          </dd>
        </dl>
        {flatSeeds.length > 0 && (
          <p className="text-[11px] text-ink-faint">
            Flat seeds use the Hugging Face resolve layout (base + file path). The
            CLI fetches from them directly; they're kept out of the magnet because
            BEP-19 clients would build the wrong URLs.
          </p>
        )}
      </Card>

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

      {/* Seeding status (kind 2005) */}
      <Card className="p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
          Seeding status ({statuses.length})
        </h2>
        {statuses.length === 0 ? (
          <p className="text-sm text-ink-dim">
            No "I'm seeding this" reports yet — be the first.
          </p>
        ) : (
          <ul className="space-y-1 text-sm">
            {statuses.map((s) => (
              <li key={s.event.id} className="flex items-center gap-2 font-mono text-xs">
                <span className="text-secondary">▲ seeding</span>
                <span className="text-ink-dim">{truncPubkey(s.event.pubkey)}</span>
                <span className="text-ink-faint ml-auto">
                  {new Date(s.event.created_at * 1000).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
        {seedingMsg && <p className="text-xs font-mono text-ink-dim">{seedingMsg}</p>}
      </Card>

      {/* Comments thread (kind 2004) */}
      <Card className="p-5 space-y-4">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
          Comments ({comments.length})
        </h2>
        <div className="flex gap-2">
          <textarea
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder="write a comment…"
            rows={2}
            className="flex-1 rounded-lg border border-edge bg-surface px-4 py-2.5 text-sm placeholder:text-ink-faint focus:outline-none focus:border-primary resize-y"
          />
          <Button onClick={submitComment} disabled={posting || !commentText.trim()}>
            {posting ? "posting…" : "Post comment"}
          </Button>
        </div>
        {postMsg && <p className="text-xs font-mono text-ink-dim">{postMsg}</p>}
        {comments.length === 0 ? (
          <p className="text-sm text-ink-dim">No comments on this model yet.</p>
        ) : (
          <ul className="space-y-3">
            {comments.map((c) => (
              <li key={c.event.id} className="border-t border-edge pt-3">
                <p className="text-sm whitespace-pre-wrap">{c.content}</p>
                <div className="mt-1 flex items-center gap-2 font-mono text-[11px] text-ink-faint">
                  <span title={c.event.pubkey}>{truncPubkey(c.event.pubkey)}</span>
                  <span>{new Date(c.event.created_at * 1000).toLocaleString()}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Report / mute */}
      <Card className="p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
          Report / mute
        </h2>
        <div className="flex flex-wrap gap-2">
          {REPORT_TYPES.map((t) => (
            <Button key={t} variant="secondary" onClick={() => report(t)}>
              report {t}
            </Button>
          ))}
          <Button variant="danger" onClick={mutePublisher}>
            mute publisher
          </Button>
        </div>
        {actionMsg && <p className="text-xs font-mono text-ink-dim">{actionMsg}</p>}
        <p className="text-[11px] text-ink-faint">
          Reports publish a signed kind-1984 (NIP-56) event; muting persists the
          publisher locally so their events are hidden in Discover/Search.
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

function Stat({ label, value, tone }: { label: string; value: number | string; tone: string }) {
  return (
    <div className="rounded-lg border border-edge bg-bg px-4 py-3">
      <div className={`font-display text-2xl font-bold ${tone}`}>{value}</div>
      <div className="text-[11px] uppercase tracking-wide text-ink-faint">{label}</div>
    </div>
  );
}
