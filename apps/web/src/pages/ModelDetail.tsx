/**
 * ModelDetail — OpenWeights v2 Terminal Archive.
 * Breadcrumbs, title + type/trust/WoT badges, publisher npub, metadata chip bar,
 * CLI download/seed + MAGNET/SEED/ZAP action bar, 2-col Swarm Health & Hybrid Torrent cards,
 * accessible tabs (Files | Comments | Seeding | Reports & Event), plus README + comments.
 */
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  Activity,
  Check,
  Copy,
  ExternalLink,
  Flag,
  Magnet,
  Network,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Upload,
  VolumeX,
  Zap,
} from "lucide-react";
import {
  classifyTrust,
  REPORT_TYPES,
  type ParsedModelEvent,
} from "@nostrface/core";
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
import {
  AsciiHealthBar,
  Badge,
  Button,
  Chip,
  CopyCommand,
  MonoInput,
  Panel,
  Segmented,
  Tabs,
} from "../components/ui";
import { HealthBadge, TrustBadge, TypeBadge } from "../components/HealthBadge";
import {
  CodeFileViewer,
  ModelCardViewer,
  isPreviewableFile,
} from "../components/FilePreview";
import { resolveHealth } from "../lib/health";
import {
  downloadCommandFor,
  humanSize,
  relativeTime,
  toNpub,
  truncHex,
  truncPubkey,
} from "../lib/format";

type DetailTab = "card" | "files" | "comments" | "seeding" | "reports";
type DownloadTab = "cli" | "bittorrent" | "webseeds";

function resolveFromCache(infoHash: string): ParsedModelEvent | null {
  return getCachedModel(infoHash) ?? null;
}

export default function ModelDetail() {
  const { infohash = "" } = useParams();
  const [copied, setCopied] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>("card");
  const [downloadTab, setDownloadTab] = useState<DownloadTab>("cli");
  const [autoSeed, setAutoSeed] = useState(true);
  const [resolved, setResolved] = useState<ParsedModelEvent | null>(null);
  const [previewFile, setPreviewFile] = useState<{ name: string; size: number; sha256?: string } | null>(null);

  useEffect(() => {
    setResolved(resolveFromCache(infohash));
    setPreviewFile(null);
  }, [infohash]);

  const { models, status } = useModelFeed(
    resolved ? undefined : { tagFilter: { x: [infohash.toLowerCase()] } },
  );
  useEffect(() => {
    if (!resolved && models.length > 0) setResolved(models[0]);
  }, [models, resolved]);

  const follows = loadFollows();
  const followed = resolved ? follows.includes(resolved.event.pubkey) : false;
  const hashesPublished = resolved
    ? resolved.files.length > 0 && resolved.files.every((f) => Boolean(f.sha256))
    : false;
  const trust = resolved
    ? classifyTrust({
        event: resolved.event,
        followed,
        hashesPublished,
      })
    : null;

  const { comments } = useComments(resolved?.event.id ?? "");
  const { statuses } = useSeedingStatus(resolved?.infoHashHex ?? "");
  const { index: healthIndex } = useSwarmHealth();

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
          ? "seeding status published (kind 2005)"
          : "published — some relays rejected it",
      );
    } catch (err) {
      setSeedingMsg(err instanceof Error ? err.message : String(err));
    }
  };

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
          ? `report (${reportType}) published (kind 1984)`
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

  const copy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied((cur) => (cur === label ? null : cur)), 1500);
    } catch {
      /* clipboard denied */
    }
  };

  if (!resolved) {
    return (
      <main className="mx-auto max-w-[1440px] px-4 sm:px-6 py-10 space-y-4">
        <Panel className="p-8 text-center font-mono text-xs text-ink-dim">
          {status === "connecting"
            ? "querying relays for this infohash…"
            : status === "error"
              ? "no relay reachable — open Settings and configure a relay"
              : `no kind-2003 event found for ${infohash}`}
        </Panel>
        <Link to="/discover" className="font-mono text-xs text-primary hover:underline inline-block">
          ← Back to Discover
        </Link>
      </main>
    );
  }

  const m = resolved;
  const magnet = magnetFor(m);
  const shaCount = m.files.filter((f) => f.sha256).length;
  const health = resolveHealth(m, healthIndex);
  const flatSeeds = m.webSeedEntries.filter((w) => w.flat);
  const bep19Seeds = m.webSeedEntries.filter((w) => !w.flat);
  const downloadCmd = downloadCommandFor(m, autoSeed);
  const httpsOnlyCmd = `${downloadCommandFor(m, false)} --no-p2p`;
  const upstreamRevUrl =
    m.upstream && m.revision && /huggingface\.co\//.test(m.upstream)
      ? `${m.upstream.replace(/\/+$/, "")}/tree/${m.revision}`
      : null;
  const publisherNpub = toNpub(m.event.pubkey);
  const [orgPart, namePart] = m.modelId.includes("/")
    ? m.modelId.split("/", 2)
    : ["", m.modelId];

  return (
    <main className="mx-auto max-w-[1440px] px-4 sm:px-6 py-6 space-y-5">
      {/* Header Panel */}
      <Panel className="p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap font-mono text-[11px] text-ink-faint">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 flex-wrap">
            <Link to="/discover" className="hover:text-primary">
              Discover
            </Link>
            <span>/</span>
            <Link to={`/search?type=${m.type}`} className="hover:text-primary">
              {m.type === "dataset" ? "Datasets" : "Models"}
            </Link>
            {orgPart && (
              <>
                <span>/</span>
                <span>{orgPart}</span>
              </>
            )}
            <span>/</span>
            <span className="text-ink-dim">{namePart}</span>
          </nav>
          <span>
            NOSTR KIND {m.event.kind} · EVENT {truncHex(m.event.id, 6, 4)}
          </span>
        </div>

        {/* Title + badges */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
              {m.title}
            </h1>
            <TypeBadge type={m.type} />
            <TrustBadge hashesPublished={hashesPublished} followed={followed} />
            {trust?.signatureValid ? (
              <Badge tone="verified">
                <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                sig valid
              </Badge>
            ) : (
              <Badge tone="danger">
                <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                sig invalid
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2.5 flex-wrap font-mono text-xs">
            <span className="text-ink-faint">Publisher:</span>
            {(lightning?.displayName || lightning?.name) && (
              <Link
                to={`/p/${publisherNpub}`}
                className="inline-flex items-center gap-1.5 font-sans text-xs font-semibold text-ink hover:text-primary transition-colors"
              >
                {lightning.picture &&
                  /^https:\/\/nostrface\.co\//.test(lightning.picture) && (
                    <img
                      src={lightning.picture}
                      alt=""
                      className="w-4 h-4 rounded-[3px] border border-edge"
                    />
                  )}
                <span>{lightning.displayName || lightning.name}</span>
              </Link>
            )}
            {lightning?.nip05Verified && lightning.nip05Display && (
              <Link to={`/p/${publisherNpub}`}>
                <Badge tone="verified" className="normal-case tracking-normal hover:border-primary">
                  <Check className="w-3 h-3" aria-hidden="true" />
                  {lightning.nip05Display}
                </Badge>
              </Link>
            )}
            <button
              type="button"
              onClick={() => copy("pub", publisherNpub)}
              className="inline-flex items-center gap-1.5 rounded border border-edge bg-panel-subtle px-2 py-0.5 text-ink hover:border-primary transition-colors cursor-pointer"
              title={`Click to copy ${publisherNpub}`}
            >
              <span>{truncHex(publisherNpub, 16, 8)}</span>
              {copied === "pub" ? (
                <Check className="w-3 h-3 text-ok" aria-hidden="true" />
              ) : (
                <Copy className="w-3 h-3 text-ink-faint" aria-hidden="true" />
              )}
            </button>
            {!(lightning?.displayName || lightning?.name) && (
              <Link
                to={`/p/${publisherNpub}`}
                className="text-primary hover:underline"
              >
                Profile →
              </Link>
            )}
            <span className={followed ? "text-ok" : "text-ink-faint"}>
              · {followed ? "WoT: Followed publisher" : "Not in follow list"}
            </span>
            {trust && trust.warnings.length > 0 && (
              <span className="text-warn">· {trust.warnings.join(" · ")}</span>
            )}
          </div>
        </div>

        {/* Metadata chip strip */}
        <div className="flex items-center gap-2 flex-wrap pt-1">
          {m.license && <Chip>license: {m.license}</Chip>}
          {m.architecture && <Chip>arch: {m.architecture}</Chip>}
          {m.quantization && <Chip tone="primary">quant: {m.quantization}</Chip>}
          {m.params && <Chip>params: {m.params}</Chip>}
          {m.totalSize > 0 && <Chip>size: {humanSize(m.totalSize)}</Chip>}
          {m.formats.map((f) => (
            <Chip key={f}>{f}</Chip>
          ))}
          {m.revision &&
            (upstreamRevUrl ? (
              <a
                href={upstreamRevUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded border border-info/40 bg-info-tint px-2 py-0.5 font-mono text-[10px] font-medium text-info hover:underline"
              >
                revision: {truncHex(m.revision, 8, 0)}
                <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
              </a>
            ) : (
              <Chip tone="info">revision: {truncHex(m.revision, 10, 0)}</Chip>
            ))}
          {m.upstream && /^https?:\/\//.test(m.upstream) && (
            <a
              href={m.upstream}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel-subtle px-2 py-0.5 font-mono text-[10px] text-ink-dim hover:border-primary hover:text-primary"
            >
              upstream
              <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
            </a>
          )}
        </div>
      </Panel>

      {/* Download & Use Card (CLI Pull | BitTorrent | WebSeeds) */}
      <Panel className="p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-primary" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold tracking-tight text-ink">
              Download &amp; Use
            </h2>
          </div>
          <Segmented<DownloadTab>
            ariaLabel="Download method"
            value={downloadTab}
            onChange={setDownloadTab}
            options={[
              { value: "cli", label: "CLI Pull" },
              { value: "bittorrent", label: "BitTorrent" },
              {
                value: "webseeds",
                label:
                  m.webSeedEntries.length > 0
                    ? `WebSeeds (${m.webSeedEntries.length})`
                    : "WebSeeds",
              },
            ]}
          />
        </div>

        {downloadTab === "cli" && (
          <div className="space-y-3">
            <div className="rounded border border-edge-strong bg-panel-subtle overflow-hidden">
              <div className="flex items-center justify-between gap-3 flex-wrap px-4 py-2.5 border-b border-edge bg-panel/60">
                <span className="font-mono text-xs text-ink-dim">
                  Verified Multi-Source Pull
                </span>
                <div className="flex items-center gap-3 flex-wrap">
                  <label className="inline-flex items-center gap-2 font-mono text-xs text-ink-dim hover:text-ink cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoSeed}
                      onChange={(e) => setAutoSeed(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-edge-strong accent-primary cursor-pointer"
                    />
                    <span>
                      Auto-seed (<code className="text-ink">--seed</code>)
                    </span>
                  </label>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => copy("cli-cmd", downloadCmd)}
                    aria-label={`Copy command: ${downloadCmd}`}
                  >
                    {copied === "cli-cmd" ? (
                      <Check className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {copied === "cli-cmd" ? "Copied" : "Copy"}
                  </Button>
                </div>
              </div>
              <div className="px-4 py-3.5 font-mono text-xs sm:text-sm text-ink overflow-x-auto">
                <span className="text-primary select-none mr-2">$</span>
                <code className="whitespace-nowrap">{downloadCmd}</code>
              </div>
            </div>

            {m.type !== "dataset" && (
              <div className="space-y-1.5">
                <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                  Or verify SHA-256 on disk &amp; launch local inference in one command (llama-server / mlx_lm / vllm / ollama)
                </div>
                <CopyCommand
                  command={`nf run ${m.modelId}${m.revision ? ` --revision ${m.revision}` : ""}`}
                />
              </div>
            )}

            <div className="flex items-center justify-between gap-3 flex-wrap font-mono text-[11px] text-ink-faint">
              <div className="flex items-center gap-2 flex-wrap">
                <span>
                  Need the <code className="text-ink-dim">nf</code> CLI?
                </span>
                <Link to="/cli" className="text-primary hover:underline font-semibold">
                  Install guide &amp; .tar.gz →
                </Link>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <Button variant="secondary" size="sm" onClick={seedThis}>
                  <Upload className="w-3 h-3" aria-hidden="true" />
                  I&apos;m seeding
                </Button>
                {lightning?.lud16 && (
                  <a
                    href={`lightning:${lightning.lud16}`}
                    onClick={() => copy("lud16", lightning.lud16!)}
                    className="inline-flex items-center gap-1.5 rounded border border-warn/50 bg-warn-tint px-2.5 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-warn hover:bg-warn hover:text-on-primary transition-colors"
                    title={`Zap ${lightning.lud16}`}
                  >
                    <Zap className="w-3 h-3" aria-hidden="true" />
                    {copied === "lud16" ? "Copied LN" : "Zap"}
                  </a>
                )}
              </div>
            </div>
          </div>
        )}

        {downloadTab === "bittorrent" && (
          <div className="space-y-3">
            <div className="rounded border border-edge-strong bg-panel-subtle overflow-hidden">
              <div className="flex items-center justify-between gap-3 flex-wrap px-4 py-2.5 border-b border-edge bg-panel/60">
                <span className="font-mono text-xs text-ink-dim">
                  {m.infoHashV2 ? "BEP-52 Hybrid v1 + v2 Magnet URI" : "BitTorrent v1 Magnet URI"}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => copy("magnet", magnet)}
                >
                  {copied === "magnet" ? (
                    <Check className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {copied === "magnet" ? "Copied" : "Copy URI"}
                </Button>
              </div>
              <div className="px-4 py-3 font-mono text-xs text-ink-dim break-all max-h-24 overflow-y-auto">
                {magnet}
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <a
                href={magnet}
                className="ow-btn-primary inline-flex items-center gap-1.5 rounded bg-primary px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-on-primary hover:bg-primary-hover ow-glow"
              >
                <Magnet className="w-3.5 h-3.5" aria-hidden="true" />
                Open Magnet
              </a>
              <Button variant="secondary" onClick={seedThis}>
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Announce &quot;I&apos;m seeding&quot;
              </Button>
              {lightning?.lud16 && (
                <a
                  href={`lightning:${lightning.lud16}`}
                  onClick={() => copy("lud16", lightning.lud16!)}
                  className="inline-flex items-center gap-1.5 rounded border border-warn/50 bg-warn-tint px-3.5 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-warn hover:bg-warn hover:text-on-primary transition-colors"
                  title={`Zap ${lightning.lud16}`}
                >
                  <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                  {copied === "lud16" ? "Copied LN" : "Zap"}
                </a>
              )}
            </div>
          </div>
        )}

        {downloadTab === "webseeds" && (
          <div className="space-y-3">
            <div className="rounded border border-edge-strong bg-panel-subtle overflow-hidden">
              <div className="flex items-center justify-between gap-3 flex-wrap px-4 py-2.5 border-b border-edge bg-panel/60">
                <span className="font-mono text-xs text-ink-dim">
                  HTTPS-Only Pull (WebSeeds, no BitTorrent peers)
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => copy("https-cmd", httpsOnlyCmd)}
                >
                  {copied === "https-cmd" ? (
                    <Check className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {copied === "https-cmd" ? "Copied" : "Copy"}
                </Button>
              </div>
              <div className="px-4 py-3.5 font-mono text-xs sm:text-sm text-ink overflow-x-auto">
                <span className="text-primary select-none mr-2">$</span>
                <code className="whitespace-nowrap">{httpsOnlyCmd}</code>
              </div>
            </div>

            {m.webSeedEntries.length === 0 ? (
              <p className="font-mono text-xs text-ink-faint">
                No HTTP WebSeed URLs published on this kind-2003 event — use CLI Pull or BitTorrent to fetch from P2P peers.
              </p>
            ) : (
              <div className="space-y-1.5">
                {m.webSeedEntries.map((w) => (
                  <div
                    key={w.url}
                    className="flex items-center justify-between gap-2 rounded border border-edge bg-panel-subtle px-3 py-2 font-mono text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Badge tone={w.flat ? "info" : "verified"}>
                        {w.flat ? "FLAT HF" : "BEP-19"}
                      </Badge>
                      <span className="truncate text-ink-dim" title={w.url}>
                        {w.url}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => copy(`ws:${w.url}`, w.url)}
                      className="text-ink-faint hover:text-primary shrink-0 cursor-pointer"
                      aria-label={`Copy WebSeed URL ${w.url}`}
                    >
                      {copied === `ws:${w.url}` ? (
                        <Check className="w-3.5 h-3.5 text-ok" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {seedingMsg && (
          <div className="font-mono text-[11px] text-ok">{seedingMsg}</div>
        )}
      </Panel>

      {/* 2-Col Telemetry: Swarm Health + Hybrid Torrent */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Swarm Health Card */}
        <Panel className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-primary" aria-hidden="true" />
              <h2 className="font-display text-base font-bold text-ink">Swarm Health</h2>
            </div>
            <HealthBadge h={health} />
          </div>

          {health.source === "none" ? (
            <div className="rounded border border-edge bg-panel-subtle p-4 font-mono text-xs text-ink-dim space-y-1.5">
              <p>No tracker-scrape report (kind 2005, source=tracker-scrape) for this infohash yet.</p>
              <p className="text-ink-faint">
                Run <code className="text-ink">nf scrape {m.modelId} --publish</code> or follow a scraper pubkey in Settings.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded border border-edge bg-panel-subtle p-3">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                    Seeders
                  </div>
                  <div className="font-display text-2xl font-bold text-ok mt-1 tabular-nums">
                    {health.seeders}
                  </div>
                </div>
                <div className="rounded border border-edge bg-panel-subtle p-3">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                    Leechers
                  </div>
                  <div className="font-display text-2xl font-bold text-warn mt-1 tabular-nums">
                    {health.leechers}
                  </div>
                </div>
                <div className="rounded border border-edge bg-panel-subtle p-3">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                    Completed
                  </div>
                  <div className="font-display text-2xl font-bold text-ink mt-1 tabular-nums">
                    {health.completed ?? "—"}
                  </div>
                </div>
              </div>

              <div className="rounded border border-edge bg-panel-subtle p-3 space-y-1.5">
                <div className="flex items-center justify-between font-mono text-[11px]">
                  <span className="text-ink-dim">Swarm Availability</span>
                  <span className="text-ink-faint">
                    {health.source === "trusted" ? "Trusted reporter" : "Claimed"}
                  </span>
                </div>
                <AsciiHealthBar seeders={health.seeders} health={health.health} />
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap font-mono text-[11px] text-ink-dim">
                <span>
                  Source:{" "}
                  <span className={health.source === "trusted" ? "text-ok" : "text-warn"}>
                    {health.reporter ? truncPubkey(health.reporter) : "publisher"} (
                    {health.source === "trusted"
                      ? "Trusted"
                      : health.scrapedAt
                        ? "Claimed scrape"
                        : "Self-reported"}
                    )
                  </span>
                </span>
                {health.scrapedAt && (
                  <span className="text-ink-faint">scraped {relativeTime(health.scrapedAt)}</span>
                )}
              </div>

              {health.trackers.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                    Answered By ({health.trackers.length})
                  </div>
                  <div className="space-y-1">
                    {health.trackers.map((t) => (
                      <div
                        key={t}
                        className="flex items-center justify-between gap-2 rounded border border-edge bg-panel-subtle px-3 py-1.5 font-mono text-[11px]"
                      >
                        <span className="truncate text-ink">{t}</span>
                        <span className="text-ok shrink-0">ONLINE</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </Panel>

        {/* Hybrid Torrent Card */}
        <Panel className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Network className="w-4 h-4 text-primary" aria-hidden="true" />
              <h2 className="font-display text-base font-bold text-ink">
                {m.infoHashV2 ? "Hybrid Torrent v1 + v2" : "BitTorrent v1"}
              </h2>
            </div>
            <Badge tone={m.infoHashV2 ? "verified" : "info"}>
              {m.infoHashV2 ? "BEP-52 Hybrid" : "BEP-3 v1"}
            </Badge>
          </div>

          <div className="space-y-2.5">
            <div className="rounded border border-edge bg-panel-subtle p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                  V1 Infohash (BTIH)
                </div>
                <div className="font-mono text-xs text-primary break-all mt-0.5">
                  btih:{m.infoHashHex}
                </div>
              </div>
              <button
                type="button"
                onClick={() => copy("v1", m.infoHashHex)}
                className="rounded border border-edge-strong bg-panel p-1.5 text-ink-dim hover:border-primary hover:text-primary cursor-pointer shrink-0"
                aria-label="Copy v1 infohash"
              >
                {copied === "v1" ? (
                  <Check className="w-3.5 h-3.5 text-ok" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            <div className="rounded border border-edge bg-panel-subtle p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                  V2 Infohash (BTMH)
                </div>
                <div className="font-mono text-xs text-info break-all mt-0.5">
                  {m.infoHashV2 ? (
                    `btmh:1220${m.infoHashV2}`
                  ) : (
                    <span className="text-ink-faint">Not published (v1-only torrent)</span>
                  )}
                </div>
              </div>
              {m.infoHashV2 && (
                <button
                  type="button"
                  onClick={() => copy("v2", m.infoHashV2!)}
                  className="rounded border border-edge-strong bg-panel p-1.5 text-ink-dim hover:border-primary hover:text-primary cursor-pointer shrink-0"
                  aria-label="Copy v2 infohash"
                >
                  {copied === "v2" ? (
                    <Check className="w-3.5 h-3.5 text-ok" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
              Announce Trackers ({m.trackers.length})
            </div>
            <div className="rounded border border-edge bg-panel-subtle px-3 py-2 font-mono text-[11px] space-y-1">
              {m.trackers.length > 0 ? (
                m.trackers.map((t) => (
                  <div key={t} className="truncate text-ink-dim" title={t}>
                    {t}
                  </div>
                ))
              ) : (
                <span className="text-ink-faint">None — DHT / web seeds only</span>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
              Web Seeds (BEP-19 vs Flat HF)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="rounded border border-edge bg-panel-subtle p-2.5 space-y-1">
                <div className="flex items-center justify-between font-mono text-[10px]">
                  <span className="text-ok font-semibold">BEP-19 HTTP SEED</span>
                  <span className="text-ink-faint">{bep19Seeds.length}</span>
                </div>
                {bep19Seeds.length > 0 ? (
                  bep19Seeds.map((w) => (
                    <div key={w.url} className="font-mono text-[10px] text-ink-dim truncate" title={w.url}>
                      {w.url}
                    </div>
                  ))
                ) : (
                  <div className="font-mono text-[10px] text-ink-faint">—</div>
                )}
              </div>
              <div className="rounded border border-edge bg-panel-subtle p-2.5 space-y-1">
                <div className="flex items-center justify-between font-mono text-[10px]">
                  <span className="text-info font-semibold">FLAT HF MIRROR</span>
                  <span className="text-ink-faint">{flatSeeds.length}</span>
                </div>
                {flatSeeds.length > 0 ? (
                  flatSeeds.map((w) => (
                    <div key={w.url} className="font-mono text-[10px] text-ink-dim truncate" title={w.url}>
                      {w.url}
                    </div>
                  ))
                ) : (
                  <div className="font-mono text-[10px] text-ink-faint">—</div>
                )}
              </div>
            </div>
          </div>
        </Panel>
      </div>

      {/* Tabs: Model Card | Files | Comments | Seeding | Reports & Event */}
      <Panel className="overflow-hidden">
        <div className="px-4 sm:px-5 pt-2">
          <Tabs<DetailTab>
            ariaLabel="Artifact details"
            value={tab}
            onChange={setTab}
            options={[
              { value: "card", label: "Model Card" },
              { value: "files", label: `Files (${m.files.length})` },
              { value: "comments", label: `Comments (${comments.length})` },
              { value: "seeding", label: `Seeding (${statuses.length})` },
              { value: "reports", label: "Reports & Event" },
            ]}
          />
        </div>

        <div className="p-4 sm:p-5">
          {tab === "card" && (
            <div role="tabpanel">
              <ModelCardViewer
                model={m}
                onSelectFile={(f) => {
                  setPreviewFile(f);
                  setTab("files");
                }}
              />
            </div>
          )}

          {tab === "files" && (
            <div role="tabpanel" className="space-y-4">
              {previewFile && (
                <CodeFileViewer
                  model={m}
                  file={previewFile}
                  onClose={() => setPreviewFile(null)}
                />
              )}
              {m.files.length === 0 ? (
                <p className="font-mono text-xs text-ink-dim">No file entries published in this event.</p>
              ) : (
                <div tabIndex={0} role="region" aria-label="Published files" className="table-wrapper">
                  <table className="w-full text-left border-collapse min-w-[600px]">
                    <thead>
                      <tr className="border-b border-edge font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                        <th scope="col" className="py-2 pr-3">Path</th>
                        <th scope="col" className="py-2 px-3 text-right">Size</th>
                        <th scope="col" className="py-2 px-3">SHA-256</th>
                        <th scope="col" className="py-2 pl-3 text-right">Status / Preview</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-edge/70 font-mono text-xs">
                      {m.files.map((f) => {
                        const canPreview = isPreviewableFile(f.name, f.size);
                        const isOpen = previewFile?.name === f.name;
                        return (
                          <tr key={f.name} className="hover:bg-panel-elevated/50">
                            <th scope="row" className="py-2.5 pr-3 font-normal text-ink break-all">
                              {canPreview ? (
                                <button
                                  type="button"
                                  onClick={() => setPreviewFile(isOpen ? null : f)}
                                  className="text-left hover:text-primary hover:underline cursor-pointer"
                                >
                                  {f.name}
                                </button>
                              ) : (
                                f.name
                              )}
                            </th>
                            <td className="py-2.5 px-3 text-right text-ink-dim whitespace-nowrap tabular-nums">
                              {humanSize(f.size)}
                            </td>
                            <td className="py-2.5 px-3 text-ink-dim whitespace-nowrap">
                              {f.sha256 ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <span title={f.sha256}>{truncHex(f.sha256, 10, 8)}</span>
                                  <button
                                    type="button"
                                    onClick={() => copy(`sha:${f.name}`, f.sha256!)}
                                    className="text-ink-faint hover:text-primary cursor-pointer"
                                    aria-label={`Copy SHA-256 for ${f.name}`}
                                  >
                                    {copied === `sha:${f.name}` ? (
                                      <Check className="w-3 h-3 text-ok" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                </span>
                              ) : (
                                <span className="text-ink-faint">not published</span>
                              )}
                            </td>
                            <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                              <span className="inline-flex items-center gap-1.5 justify-end">
                                {canPreview && (
                                  <button
                                    type="button"
                                    onClick={() => setPreviewFile(isOpen ? null : f)}
                                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                                      isOpen
                                        ? "border-primary bg-primary-tint text-primary"
                                        : "border-edge-strong bg-panel-subtle text-ink-dim hover:border-primary hover:text-primary"
                                    }`}
                                  >
                                    {isOpen ? "Close" : "Preview"}
                                  </button>
                                )}
                                {f.sha256 ? (
                                  <Badge tone="verified">SHA-256</Badge>
                                ) : (
                                  <Badge tone="unverified">No hash</Badge>
                                )}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="font-mono text-[11px] text-ink-faint">
                {shaCount}/{m.files.length} files declare publisher SHA-256 digests. Full byte-level verification runs locally during{" "}
                <code className="text-ink-dim">nf pull</code> / <code className="text-ink-dim">nf verify</code>.
              </p>
            </div>
          )}

          {tab === "comments" && (
            <div role="tabpanel" className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-2">
                <textarea
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Write a signed kind-2004 comment…"
                  rows={2}
                  className="flex-1 rounded border border-edge-strong bg-panel-subtle px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-primary resize-y"
                />
                <Button onClick={submitComment} disabled={posting || !commentText.trim()}>
                  {posting ? "Posting…" : "Post comment"}
                </Button>
              </div>
              {postMsg && <p className="font-mono text-xs text-ok">{postMsg}</p>}
              {comments.length === 0 ? (
                <p className="font-mono text-xs text-ink-dim">No kind-2004 comments on this artifact yet.</p>
              ) : (
                <ul className="space-y-3">
                  {comments.map((c) => (
                    <li
                      key={c.event.id}
                      className="rounded border border-edge bg-panel-subtle p-3.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                        <span className="text-primary" title={toNpub(c.event.pubkey)}>
                          {truncPubkey(c.event.pubkey)}
                        </span>
                        <span className="text-ink-faint">{relativeTime(c.event.created_at)}</span>
                      </div>
                      <p className="text-sm text-ink whitespace-pre-wrap">{c.content}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {tab === "seeding" && (
            <div role="tabpanel" className="space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="font-mono text-xs text-ink-dim">
                  Self-announced kind-2005 seeding pledges for this infohash.
                </p>
                <Button variant="secondary" size="sm" onClick={seedThis}>
                  <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                  Announce "I'm seeding this"
                </Button>
              </div>
              {statuses.length === 0 ? (
                <p className="font-mono text-xs text-ink-faint">
                  No "I'm seeding this" announcements yet — be the first.
                </p>
              ) : (
                <ul className="divide-y divide-edge/70 rounded border border-edge bg-panel-subtle px-3.5">
                  {statuses.map((s) => (
                    <li
                      key={s.event.id}
                      className="py-2.5 flex items-center justify-between gap-2 font-mono text-xs"
                    >
                      <span className="inline-flex items-center gap-2">
                        <span className="text-ok font-semibold">▲ SEEDING</span>
                        <span className="text-ink-dim" title={toNpub(s.event.pubkey)}>
                          {truncPubkey(s.event.pubkey)}
                        </span>
                      </span>
                      <span className="text-ink-faint">{relativeTime(s.event.created_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {tab === "reports" && (
            <div role="tabpanel" className="space-y-5">
              <div className="space-y-2.5">
                <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                  Moderation — NIP-56 Report (kind 1984) &amp; Local Mute
                </div>
                <div className="flex flex-wrap gap-2">
                  {REPORT_TYPES.map((t) => (
                    <Button key={t} variant="secondary" size="sm" onClick={() => report(t)}>
                      <Flag className="w-3 h-3" aria-hidden="true" />
                      Report {t}
                    </Button>
                  ))}
                  <Button variant="danger" size="sm" onClick={mutePublisher}>
                    <VolumeX className="w-3 h-3" aria-hidden="true" />
                    Mute publisher
                  </Button>
                </div>
                {actionMsg && <p className="font-mono text-xs text-primary">{actionMsg}</p>}
                <p className="font-mono text-[11px] text-ink-faint">
                  Reports sign and publish a kind-1984 event to your relays. Muting hides this publisher locally across Discover and Search.
                </p>
              </div>

              <div className="border-t border-edge pt-4 space-y-2">
                <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                  Signed Nostr Event Envelope
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-[130px_1fr] gap-x-3 gap-y-1.5 font-mono text-xs">
                  <dt className="text-ink-faint">kind</dt>
                  <dd className="text-ink">{m.event.kind}</dd>
                  <dt className="text-ink-faint">event id</dt>
                  <dd className="text-ink break-all">{m.event.id}</dd>
                  <dt className="text-ink-faint">publisher</dt>
                  <dd className="text-ink break-all">{m.event.pubkey}</dd>
                  <dt className="text-ink-faint">signature</dt>
                  <dd className="text-ink-dim break-all">{truncHex(m.event.sig, 16, 12)}</dd>
                  <dt className="text-ink-faint">created</dt>
                  <dd className="text-ink">{new Date(m.event.created_at * 1000).toISOString()}</dd>
                </dl>
                <div className="flex items-center gap-2 pt-2">
                  <MonoInput readOnly value={m.infoHashHex} className="max-w-md" aria-label="v1 infohash" />
                  <Button variant="secondary" size="sm" onClick={() => copy("hash", m.infoHashHex)}>
                    {copied === "hash" ? "Copied" : "Copy hash"}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </Panel>

      {/* Bottom 2-col: Description / README + Quick Comments preview */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_420px] gap-5">
        <Panel className="p-5 space-y-3">
          <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-widest text-ink-faint">
            <span>Description / Notes</span>
            {m.categories.length > 0 && (
              <span className="flex items-center gap-1">
                {m.categories.map((c) => (
                  <Chip key={c}>{c}</Chip>
                ))}
              </span>
            )}
          </div>
          {m.description ? (
            <p className="text-sm text-ink-dim whitespace-pre-wrap leading-relaxed">{m.description}</p>
          ) : (
            <p className="font-mono text-xs text-ink-faint">
              No description text attached to this kind-2003 event.
            </p>
          )}
        </Panel>

        <Panel className="p-5 space-y-3">
          <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-widest">
            <span className="text-ink-faint">Nostr Comments ({comments.length})</span>
            <span className="text-primary">KIND 2004</span>
          </div>
          {comments.length === 0 ? (
            <p className="font-mono text-xs text-ink-faint">
              No comments yet — switch to the Comments tab to post a signed review.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {comments.slice(0, 3).map((c) => (
                <li
                  key={c.event.id}
                  className="rounded border border-edge bg-panel-subtle p-3 space-y-1"
                >
                  <div className="flex items-center justify-between font-mono text-[10px]">
                    <span className="text-primary">{truncPubkey(c.event.pubkey)}</span>
                    <span className="text-ink-faint">{relativeTime(c.event.created_at)}</span>
                  </div>
                  <p className="text-xs text-ink whitespace-pre-wrap line-clamp-3">{c.content}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </main>
  );
}
