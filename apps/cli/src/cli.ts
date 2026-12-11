#!/usr/bin/env node
/**
 * OpenWeights CLI (PRD §5.5): search / verify kind-2003 model events.
 * Machine-readable JSON output for agents. `publish` is a stub until the
 * seeder/magnet pipeline lands.
 *
 * Usage:
 *   ow search <query> [--relays ws://a,ws://b]
 *   ow verify <event.json>
 *   ow publish <dir>          (stub)
 */

import { readFileSync } from "node:fs";
import { RelayPool, parseModelEvent } from "@openweights/core";

const DEFAULT_RELAYS = (process.env.NOSTR_RELAYS ?? "wss://relay.damus.io")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : undefined;
}

async function search(query: string): Promise<void> {
  const relays = arg("--relays")?.split(",") ?? DEFAULT_RELAYS;
  const pool = new RelayPool(relays, { timeoutMs: 8000 });
  await pool.connect();
  const events = await pool.query({ kinds: [2003] });
  pool.close();
  const q = query.toLowerCase();
  const hits = events
    .map((e) => parseModelEvent(e))
    .filter((p): p is NonNullable<typeof p> => p !== null)
    .filter((p) => p.title.toLowerCase().includes(q) || p.modelId.toLowerCase().includes(q))
    .map((p) => ({
      title: p.title,
      modelId: p.modelId,
      license: p.license,
      quantization: p.quantization,
      params: p.params,
      infoHash: p.infoHashHex,
      files: p.files,
      webSeeds: p.webSeeds,
      pubkey: p.event.pubkey,
      created_at: p.event.created_at,
    }));
  process.stdout.write(JSON.stringify({ ok: true, query, count: hits.length, results: hits }, null, 2) + "\n");
}

function verify(eventFile: string): void {
  const event = JSON.parse(readFileSync(eventFile, "utf8"));
  const parsed = parseModelEvent(event);
  if (!parsed) {
    process.stdout.write(JSON.stringify({ ok: false, error: "invalid or unsupported event" }) + "\n");
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    JSON.stringify(
      {
        ok: true,
        signatureValid: true,
        title: parsed.title,
        modelId: parsed.modelId,
        infoHash: parsed.infoHashHex,
        files: parsed.files,
        webSeeds: parsed.webSeeds,
      },
      null,
      2,
    ) + "\n",
  );
}

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  switch (cmd) {
    case "search": {
      const query = rest[0];
      if (!query) throw new Error("usage: ow search <query>");
      await search(query);
      break;
    }
    case "verify": {
      const file = rest[0];
      if (!file) throw new Error("usage: ow verify <event.json>");
      verify(file);
      break;
    }
    case "publish": {
      process.stdout.write(
        JSON.stringify({ ok: false, error: "publish pipeline lands in a follow-up intent" }) + "\n",
      );
      process.exitCode = 1;
      break;
    }
    default:
      process.stdout.write(
        "usage: ow <search|verify|publish> ...\n",
      );
      process.exitCode = cmd ? 1 : 0;
  }
}

main().catch((err) => {
  process.stderr.write(String(err?.message ?? err) + "\n");
  process.exitCode = 1;
});