/**
 * Search (PRD §5.2): text query plus org/license/architecture/quantization
 * filters over the relay-fed kind-2003 pool (client-side narrowing).
 */
import { useMemo, useState } from "react";
import { useModelFeed } from "../lib/feed";
import { loadMutes } from "../lib/store";
import { Badge, Card, LoadingLine } from "../components/ui";
import ModelCard from "../components/ModelCard";

const LICENSES = ["MIT", "Apache-2.0", "Llama Community", "Other"];
const ARCHS = ["transformer", "moe", "other"];
const QUANTS = ["Q4_K_M", "Q5_K_M", "Q8_0", "FP16", "other"];

export default function Search() {
  const { models, status, error } = useModelFeed();
  const [text, setText] = useState("");
  const [license, setLicense] = useState<string>("");
  const [arch, setArch] = useState<string>("");
  const [quant, setQuant] = useState<string>("");
  const [mutes] = useState<string[]>(() => loadMutes());

  const results = useMemo(() => {
    const q = text.trim().toLowerCase();
    const muteSet = new Set(mutes);
    return models.filter((m) => {
      if (muteSet.has(m.event.pubkey)) return false;
      if (q) {
        const hay = `${m.title} ${m.modelId} ${m.description ?? ""}`.toLowerCase();
        if (!q.split(/\s+/).every((tok) => hay.includes(tok))) return false;
      }
      if (license && license !== "Other" && m.license !== license) return false;
      if (license === "Other") {
        const lic = m.license ?? "";
        if (lic && !LICENSES.slice(0, 3).includes(lic)) return false;
      }
      if (arch && arch !== "other" && m.architecture !== arch) return false;
      if (quant && quant !== "other" && m.quantization !== quant) return false;
      return true;
    });
  }, [models, text, license, arch, quant, mutes]);

  const dot = status === "open" ? "online" : status === "error" ? "offline" : "connecting";

  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-6">
        <aside className="space-y-6">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-faint mb-2">
              License
            </h2>
            <SegmentedLocal
              value={license}
              onChange={setLicense}
              options={["", ...LICENSES]}
            />
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-faint mb-2">
              Architecture
            </h2>
            <SegmentedLocal
              value={arch}
              onChange={setArch}
              options={["", ...ARCHS]}
            />
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-faint mb-2">
              Quantization
            </h2>
            <SegmentedLocal
              value={quant}
              onChange={setQuant}
              options={["", ...QUANTS]}
            />
          </div>
        </aside>

        <section className="space-y-4">
          <form
            onSubmit={(e) => e.preventDefault()}
            className="flex gap-2"
            aria-label="search models"
          >
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder='search "qwen 72b q4" …'
              className="flex-1 rounded-lg border border-edge bg-surface px-4 py-2.5 text-sm placeholder:text-ink-faint focus:outline-none focus:border-primary"
            />
          </form>

          <div className="flex items-center gap-3 flex-wrap">
            <Badge tone="info">
              {results.length} result{results.length === 1 ? "" : "s"}
              {text.trim() ? ` for "${text.trim()}"` : ""}
            </Badge>
            {status === "connecting" || status === "degraded" ? (
              <LoadingLine text="querying relays..." />
            ) : (
              <span className="flex items-center gap-1.5 font-mono text-[11px] text-ink-faint">
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    dot === "online"
                      ? "bg-secondary"
                      : dot === "offline"
                        ? "bg-danger"
                        : "bg-warn ow-pulse"
                  }`}
                />
                {status}
              </span>
            )}
          </div>

          {error && (
            <Card className="p-4 text-sm text-danger border-danger/40 font-mono break-all">
              {error}
            </Card>
          )}

          {status !== "error" && results.length === 0 && (
            <Card className="p-8 text-center text-sm text-ink-dim">
              {models.length === 0
                ? "No kind-2003 events on the relays yet."
                : "No matches for the current filters."}
            </Card>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {results.map((m) => (
              <ModelCard key={m.event.id} m={m} />
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}

function SegmentedLocal({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: string[];
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o || "any"}
          type="button"
          onClick={() => onChange(o)}
          className={`rounded px-2 py-1 text-xs font-medium border transition-colors ${
            value === o
              ? "border-primary text-primary bg-primary/10"
              : "border-edge text-ink-dim hover:text-ink"
          }`}
        >
          {o || "any"}
        </button>
      ))}
    </div>
  );
}