#!/usr/bin/env node
/**
 * OpenWeights CLI (PRD section 5.5) — agent/developer interface for the
 * Nostr-native open-weight model layer. Every command prints JSON.
 *
 * Usage:
 *   ow publish <dir> --id org/model [--title T] [--license L] [--arch A]
 *        [--quant Q] [--params P] [--relays ws://a,ws://b]
 *        [--nsec nsec1... | OW_NSEC env] [--webseed url]... [--piece-length N]
 *        [--out dir]
 *   ow search <query> [--relay ws://a | --relays a,b]
 *   ow info <org/model> [--relay ws://a | --relays a,b]
 *   ow verify --event-file ev.json --dir ./downloads
 *   ow download <org/model> --dir ./models [--relay ws://a | --relays a,b]
 *
 * Env: OW_NSEC (nsec1... or hex), OW_RELAYS (comma-separated ws:// URLs).
 */

import { runPublish } from "./publish.js";
import { runSearch } from "./search.js";
import { runInfo } from "./info.js";
import { runVerify } from "./verify.js";
import { runDownload } from "./download.js";
import { parseArgs, flag, flagAll, relayList } from "./args.js";

const USAGE = [
  "usage:",
  "  ow publish <dir> --id org/model [meta flags] [--relays ws://...] [--nsec nsec1...]",
  "  ow search <query> [--relay ws://a | --relays a,b]",
  "  ow info <org/model> [--relay ws://a | --relays a,b]",
  "  ow verify --event-file ev.json --dir ./downloads",
  "  ow download <org/model> --dir ./models [--relay ws://a | --relays a,b]",
].join("\n");

function envRelays(): string[] {
  return (process.env.OW_RELAYS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  const args = parseArgs(rest);

  switch (cmd) {
    case "publish": {
      const dir = args.positional[0];
      if (!dir) throw new Error(USAGE);
      const modelId = flag(args, "id");
      if (!modelId) throw new Error("publish: --id org/model is required");
      const nsec = flag(args, "nsec") ?? process.env.OW_NSEC;
      if (!nsec) throw new Error("publish: --nsec nsec1... or OW_NSEC env is required");
      const pieceLength = Number(flag(args, "piece-length") ?? 262144);
      if (!Number.isInteger(pieceLength) || pieceLength < 512) {
        throw new Error("publish: --piece-length must be an integer >= 512");
      }
      const relays = relayList(args);
      return await runPublish(
        {
          dir,
          modelId,
          title: flag(args, "title"),
          license: flag(args, "license"),
          architecture: flag(args, "arch"),
          quantization: flag(args, "quant"),
          params: flag(args, "params"),
          description: flag(args, "description"),
          relays: relays.length > 0 ? relays : envRelays(),
          nsec,
          webSeeds: flagAll(args, "webseed"),
          pieceLength,
          outDir: flag(args, "out"),
        },
        (s) => process.stdout.write(s),
      );
    }
    case "search": {
      const query = args.positional[0];
      if (!query) throw new Error(USAGE);
      const relays = relayList(args);
      return await runSearch(
        query,
        relays.length > 0 ? relays : envRelays(),
        (s) => process.stdout.write(s),
      );
    }
    case "info": {
      const modelId = args.positional[0];
      if (!modelId) throw new Error(USAGE);
      const relays = relayList(args);
      return await runInfo(
        modelId,
        relays.length > 0 ? relays : envRelays(),
        (s) => process.stdout.write(s),
      );
    }
    case "verify": {
      const eventFile = flag(args, "event-file");
      const dir = flag(args, "dir") ?? ".";
      if (!eventFile) throw new Error("verify: --event-file ev.json is required");
      return await runVerify(eventFile, dir, (s) => process.stdout.write(s));
    }
    case "download": {
      const modelId = args.positional[0];
      if (!modelId) throw new Error(USAGE);
      const dir = flag(args, "dir") ?? ".";
      const relays = relayList(args);
      return await runDownload(
        { modelId, dir, relays: relays.length > 0 ? relays : envRelays() },
        (s) => process.stdout.write(s),
      );
    }
    default:
      process.stderr.write(USAGE + "\n");
      return cmd ? 1 : 0;
  }
}

const isDirectRun =
  process.argv[1] !== undefined &&
  import.meta.url === new URL("file://" + process.argv[1]).href;

if (isDirectRun) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      process.stdout.write(JSON.stringify({ ok: false, error: message }) + "\n");
      process.stderr.write(message + "\n");
      process.exitCode = 1;
    });
}
