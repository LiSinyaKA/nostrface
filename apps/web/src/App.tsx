import { useState } from "react";

/**
 * OpenWeights web client — Discover screen stub (PRD §5.2).
 * Dark-first, technical aesthetic per the design direction; relay wiring and
 * NIP-07 login land in follow-up intents. This screen renders the layout the
 * design spec calls for: search bar, filter chips, and a results list.
 */

const FILTERS = ["WoT: follows", "License", "Architecture", "Quantization", "Recency"];

interface ModelRow {
  title: string;
  modelId: string;
  quantization?: string;
  infoHash: string;
}

const DEMO_ROWS: ModelRow[] = [
  {
    title: "Llama 3 70B Q4_K_M",
    modelId: "meta-llama/Llama-3-70B",
    quantization: "Q4_K_M",
    infoHash: "a90f9d5c…d7e8",
  },
  {
    title: "Qwen 2.5 72B fp16",
    modelId: "Qwen/Qwen2.5-72B",
    quantization: "fp16",
    infoHash: "1b2c3d4e…f0a1",
  },
];

export default function App() {
  const [query, setQuery] = useState("");
  const [rows] = useState<ModelRow[]>(DEMO_ROWS);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 font-mono">
      <header className="border-b border-zinc-800 px-6 py-4 flex items-baseline gap-3">
        <h1 className="text-lg font-bold tracking-tight text-emerald-400">open-weights</h1>
        <span className="text-xs text-zinc-500">nostr-native model discovery · kind 2003</span>
      </header>

      <main className="max-w-4xl mx-auto px-6 py-8 space-y-6">
        <form
          className="flex gap-2"
          onSubmit={(e) => e.preventDefault()}
          aria-label="search models"
        >
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='search "qwen 72b" …'
            className="flex-1 bg-zinc-900 border border-zinc-700 rounded px-3 py-2 text-sm placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            className="px-4 py-2 text-sm bg-emerald-600 hover:bg-emerald-500 text-zinc-950 font-semibold rounded"
          >
            Search
          </button>
        </form>

        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button
              key={f}
              className="text-xs px-2 py-1 rounded-full border border-zinc-700 text-zinc-400 hover:border-emerald-500 hover:text-emerald-400"
            >
              {f}
            </button>
          ))}
        </div>

        <ul className="divide-y divide-zinc-800 border border-zinc-800 rounded">
          {rows.map((r) => (
            <li key={r.modelId} className="px-4 py-3 hover:bg-zinc-900/60">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">{r.title}</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                  {r.quantization}
                </span>
              </div>
              <div className="text-xs text-zinc-500 mt-1">{r.modelId}</div>
              <div className="text-[10px] text-zinc-600 mt-1 break-all">x:{r.infoHash}</div>
            </li>
          ))}
        </ul>

        <p className="text-[11px] text-zinc-600">
          No central indexer required. Events are signed NIP-35 kind-2003 events; verify
          SHA-256 hashes before seeding.
        </p>
      </main>
    </div>
  );
}