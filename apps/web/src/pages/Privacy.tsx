/**
 * Privacy (`/privacy`) — Honest, anti-KYC privacy policy for NostrFace.co.
 */
import { Link } from "react-router-dom";
import { ExternalLink, EyeOff, HardDrive, Radio, ShieldCheck } from "lucide-react";
import { Panel } from "../components/ui";
import { ONION_URL } from "../lib/store";

export default function Privacy() {
  return (
    <main className="mx-auto max-w-[860px] px-4 sm:px-6 py-10 space-y-6">
      <div className="space-y-2">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-primary">
          PRIVACY // ZERO TELEMETRY · ZERO ACCOUNTS
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink">
          Privacy Policy
        </h1>
        <p className="font-mono text-xs text-ink-dim">
          Effective immediately · Applies to nostrface.co web client and wss://relay.nostrface.co
        </p>
      </div>

      <Panel className="p-5 sm:p-6 border-ok/40 bg-ok-tint/30 space-y-2">
        <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-ok">
          <EyeOff className="w-4 h-4" aria-hidden="true" />
          TL;DR — We do not track you
        </div>
        <p className="text-sm text-ink leading-relaxed">
          NostrFace requires no accounts, sets no tracking cookies, loads zero external CDNs or analytics scripts, and sells nothing. All fonts and icons are self-hosted inside the static app bundle.
        </p>
      </Panel>

      <Panel className="p-5 sm:p-6 space-y-5">
        <section className="space-y-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <HardDrive className="w-4 h-4 text-primary" aria-hidden="true" />
            1. What stays in your browser
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed">
            Your browser&apos;s <code className="font-mono text-xs text-ink">localStorage</code> stores only your local client preferences: configured Nostr relay URLs, your Web-of-Trust follow and mute lists, your theme preference (dark/light/system), and — if you do not use a NIP-07 browser extension — a locally generated Nostr keypair. None of this is ever transmitted to us.
          </p>
        </section>

        <section className="space-y-2 pt-4 border-t border-edge">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <Radio className="w-4 h-4 text-primary" aria-hidden="true" />
            2. Public Nostr events &amp; relays
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed">
            When you publish a model announcement (<code className="font-mono text-xs text-ink">kind:2003</code>), comment (<code className="font-mono text-xs text-ink">kind:2004</code>), seeding status (<code className="font-mono text-xs text-ink">kind:2005</code>), or moderation report (<code className="font-mono text-xs text-ink">kind:1984</code>), that signed event is intentionally public and broadcast to the relays configured in your{" "}
            <Link to="/settings" className="text-primary hover:underline">
              Settings
            </Link>
            . Public Nostr events are signed with your public key (<code className="font-mono text-xs text-ink">npub</code>) and may be mirrored by independent relays worldwide.
          </p>
        </section>

        <section className="space-y-2 pt-4 border-t border-edge">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
            3. Network metadata (IP addresses, BitTorrent, Tor)
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed">
            Standard internet connections expose your IP address to the static edge CDN (Cloudflare), any Nostr relay you connect to, and BitTorrent trackers or peers when downloading or seeding via the <code className="font-mono text-xs text-ink">nf</code> CLI. We do not keep long-term user access logs or build visitor profiles on <code className="font-mono text-xs text-ink">relay.nostrface.co</code>. For stronger network anonymity, use a VPN or route your CLI and relay traffic over Tor — see the{" "}
            <Link to="/cli" className="text-primary hover:underline">
              CLI &amp; Node guide
            </Link>
            . Official Tor v3 mirror:{" "}
            <a href={ONION_URL} className="font-mono text-xs text-primary hover:underline break-all">
              {ONION_URL}
            </a>{" "}
            (connects exclusively to its co-hosted <code className="font-mono text-xs text-ink">.onion/relay</code> with zero clearnet requests).
          </p>
        </section>

        <section className="space-y-2 pt-4 border-t border-edge">
          <h2 className="font-display text-lg font-bold text-ink">4. Contact</h2>
          <p className="text-sm text-ink-dim leading-relaxed">
            Privacy questions or security disclosures can be sent to{" "}
            <a
              href="https://x.com/nostrface"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
            >
              @nostrface on X
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
            .
          </p>
        </section>
      </Panel>
    </main>
  );
}
