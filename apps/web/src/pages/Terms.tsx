/**
 * Terms (`/terms`) — Open-source protocol & index terms for NostrFace.co.
 */
import { Link } from "react-router-dom";
import { ExternalLink, FileText, Scale, ServerOff, ShieldAlert } from "lucide-react";
import { Panel } from "../components/ui";

export default function Terms() {
  return (
    <main className="mx-auto max-w-[860px] px-4 sm:px-6 py-10 space-y-6">
      <div className="space-y-2">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-primary">
          TERMS // OPEN-SOURCE CLIENT &amp; METADATA INDEX
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink">
          Terms of Use
        </h1>
        <p className="font-mono text-xs text-ink-dim">
          MIT-licensed software · Zero central hosting of model weights or datasets
        </p>
      </div>

      <Panel className="p-5 sm:p-6 space-y-5">
        <section className="space-y-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <ServerOff className="w-4 h-4 text-primary" aria-hidden="true" />
            1. No Hosting of Model Weights or Datasets
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed">
            <code className="font-mono text-xs text-ink">nostrface.co</code> is an open-source web interface and{" "}
            <code className="font-mono text-xs text-ink">wss://relay.nostrface.co</code> is a lightweight Nostr metadata relay. Neither stores, caches, or transmits model weight binaries, checkpoints, or dataset files. All payloads are transferred directly between independent BitTorrent peers or third-party HTTP WebSeeds referenced in user-signed <code className="font-mono text-xs text-ink">kind:2003</code> metadata events.
          </p>
        </section>

        <section className="space-y-2 pt-4 border-t border-edge">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <FileText className="w-4 h-4 text-primary" aria-hidden="true" />
            2. Licenses &amp; Verification Responsibility
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed">
            Each indexed model or dataset remains governed by its respective upstream license (such as Apache-2.0, MIT, CC-BY, or model-specific community licenses). Publishers are solely responsible for the metadata they sign and broadcast. Before executing or loading downloaded files, users should verify cryptographic SHA-256 digests and publisher <code className="font-mono text-xs text-ink">npub</code> signatures locally via{" "}
            <code className="font-mono text-xs text-ink">nf pull</code> /{" "}
            <code className="font-mono text-xs text-ink">nf verify</code> and prefer safe serialization formats (e.g., <code className="font-mono text-xs text-ink">.safetensors</code>, <code className="font-mono text-xs text-ink">.gguf</code>).
          </p>
        </section>

        <section className="space-y-2 pt-4 border-t border-edge">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <ShieldAlert className="w-4 h-4 text-warn" aria-hidden="true" />
            3. Moderation &amp; Default Relay Notices
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed">
            NostrFace uses client-side Web-of-Trust filtering and local muting so every user controls what they see. You can also connect to any independent relay in{" "}
            <Link to="/settings" className="text-primary hover:underline">
              Settings
            </Link>
            . For operator notices or takedown requests regarding a specific event stored on our default relay (<code className="font-mono text-xs text-ink">wss://relay.nostrface.co</code>), contact{" "}
            <a
              href="https://x.com/nostrface"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
            >
              @nostrface on X
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>{" "}
            with the exact Nostr event ID and legal basis. We cannot alter or remove events hosted on third-party Nostr relays or external BitTorrent swarms.
          </p>
        </section>

        <section className="space-y-2 pt-4 border-t border-edge">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <Scale className="w-4 h-4 text-primary" aria-hidden="true" />
            4. MIT License &amp; No Warranty
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed">
            The NostrFace web app, <code className="font-mono text-xs text-ink">nf</code> CLI, and{" "}
            <code className="font-mono text-xs text-ink">nf-relay</code> software are released under the MIT License (
            <a
              href="https://github.com/nostrface/nostrface"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
            >
              github.com/nostrface/nostrface
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
            ) and provided &ldquo;AS IS&rdquo;, without warranty of any kind, express or implied. In no event shall the authors or relay operators be liable for any claim, damages, or other liability arising from use of the software or third-party archives.
          </p>
        </section>
      </Panel>
    </main>
  );
}
