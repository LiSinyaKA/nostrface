/**
 * Donate (`/donate` and `/donation`) — Support NostrFace relay infrastructure & development.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  Check,
  Copy,
  ExternalLink,
  Heart,
  Server,
  Zap,
} from "lucide-react";
import { Button, Panel } from "../components/ui";

const DONATION_URL = "https://pwa.cash/s/xbtoshi";
const X_URL = "https://x.com/nostrface";

export default function Donate() {
  const [copied, setCopied] = useState(false);

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(DONATION_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard denied */
    }
  };

  return (
    <main className="mx-auto max-w-[860px] px-4 sm:px-6 py-10 space-y-6">
      <div className="space-y-2">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-primary">
          SUPPORT // INDEPENDENT · AD-FREE · ZERO VC LOCK-IN
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink">
          Fund the Swarm
        </h1>
        <p className="text-sm sm:text-base text-ink-dim leading-relaxed max-w-2xl">
          NostrFace is non-commercial, MIT-licensed, and runs with zero ads, zero paywalls, and zero tracking. Donations keep the default Nostr relay, tracker health scraper, and open-source CLI online.
        </p>
      </div>

      {/* Primary Donation Card */}
      <Panel className="p-6 sm:p-8 border-primary/45 space-y-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-primary">
              <Zap className="w-4 h-4" aria-hidden="true" />
              Direct Support — No Account / No KYC
            </div>
            <h2 className="font-display text-2xl font-bold text-ink">
              Donate via pwa.cash
            </h2>
            <p className="font-mono text-xs text-ink-dim">
              100% goes toward relay VPS hosting, 24/7 BitTorrent tracker scraping, domain renewals, and core development.
            </p>
          </div>
          <a
            href={DONATION_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded bg-primary px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-wider text-on-primary hover:bg-primary-hover ow-glow transition-colors shrink-0"
          >
            <Heart className="w-3.5 h-3.5" aria-hidden="true" />
            Donate Now
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        </div>

        <div className="flex items-center gap-2 rounded border border-edge-strong bg-panel-subtle px-3.5 py-2.5 font-mono text-xs sm:text-sm">
          <code className="flex-1 min-w-0 truncate text-ink">{DONATION_URL}</code>
          <Button variant="secondary" size="sm" onClick={copyUrl}>
            {copied ? (
              <Check className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy URL"}
          </Button>
        </div>
      </Panel>

      {/* Non-monetary ways to support */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Panel className="p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 font-display text-base font-bold text-ink">
              <Activity className="w-4 h-4 text-ok" aria-hidden="true" />
              Seed Endangered Weights
            </div>
            <p className="font-mono text-xs text-ink-dim leading-relaxed">
              Pledge spare disk space to large archives with fewer than 3 active seeders.
            </p>
          </div>
          <Link to="/swarm" className="font-mono text-xs text-primary hover:underline">
            Open Pledge Simulator →
          </Link>
        </Panel>

        <Panel className="p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 font-display text-base font-bold text-ink">
              <Server className="w-4 h-4 text-info" aria-hidden="true" />
              Mirror a Nostr Relay
            </div>
            <p className="font-mono text-xs text-ink-dim leading-relaxed">
              Run <code className="text-ink">nf-relay</code> on any small VPS or Tor .onion (~60 MB RAM, zero weight binaries).
            </p>
          </div>
          <Link to="/cli" className="font-mono text-xs text-primary hover:underline">
            Relay &amp; CLI Setup →
          </Link>
        </Panel>

        <Panel className="p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 font-display text-base font-bold text-ink">
              <ExternalLink className="w-4 h-4 text-primary" aria-hidden="true" />
              Follow &amp; Share
            </div>
            <p className="font-mono text-xs text-ink-dim leading-relaxed">
              Follow updates, release notes, and new swarm drops from the maintainer on X.
            </p>
          </div>
          <a
            href={X_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
          >
            @nostrface on X
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </Panel>
      </div>
    </main>
  );
}
