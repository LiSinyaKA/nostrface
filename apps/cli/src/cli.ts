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
 *   ow hf-import <org/model> [--out dir]
 *   ow publish ... [--from-hf <org/model>]
 *   ow comment <modelId> --content ... [--relay ws://a | --relays a,b]
 *   ow seed-status <modelId> [--seeding|--no-seeding] [--relay ...]
 *   ow report <modelId> --type spam|mislabeled|malware|scam|other [--relay ...]
 *   ow torznab --port 9117 --relay ws://a [--json]
 *
 * Env: OW_NSEC (nsec1... or hex), OW_RELAYS (comma-separated ws:// URLs).
 */

import { runPublish } from "./publish.js";
import { runSearch } from "./search.js";
import { runInfo } from "./info.js";
import { runVerify } from "./verify.js";
import { runDownload } from "./download.js";
import { fetchHfModel } from "./hf.js";
import { runComment, runReport, runSeedStatus } from "./social.js";
import { runTorznabServer } from "./torznab.js";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs, flag, flagAll, relayList } from "./args.js";

const USAGE = [
  "usage:",
  "  ow publish <dir> --id org/model [meta flags] [--relays ws://...] [--nsec nsec1...]",
  "  ow search <query> [--relay ws://a | --relays a,b]",
  "  ow info <org/model> [--relay ws://a | --relays a,b]",
  "  ow verify --event-file ev.json --dir ./downloads",
  "  ow download <org/model> --dir ./models [--relay ws://a | --relays a,b]",
  "  ow hf-import <org/model> [--out dir]",
  "  ow publish <dir> --from-hf <org/model> [meta flags]   (HF metadata prefill)",
  "  ow comment <modelId> --content ... [--relay ws://a | --relays a,b]",
  "  ow seed-status <modelId> [--seeding | --no-seeding] [--relay ws://a | --relays a,b]",
  "  ow report <modelId> --type spam|mislabeled|malware|scam|other [--relay ws://a | --relays a,b]",
  "  ow torznab --port 9117 --relay ws://a [--json]   (Torznab indexer at /api)",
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
      const fromHf = flag(args, "from-hf");
      const dir = args.positional[0];
      if (!dir && !fromHf) throw new Error(USAGE);
      const modelId = flag(args, "id");
      const nsec = flag(args, "nsec") ?? process.env.OW_NSEC;
      if (dir && !nsec) throw new Error("publish: --nsec nsec1... or OW_NSEC env is required");
      // HF prefill path: metadata from huggingface.co/api/models/<id>
      let hfPrefill: {
        modelId: string;
        title?: string;
        license?: string;
        architecture?: string;
        params?: string;
      } | null = null;
      if (fromHf) {
        const meta = await fetchHfModel(fromHf);
        hfPrefill = {
          modelId: fromHf,
          title: meta.modelId,
          license: meta.license,
          architecture: meta.architecture,
          params: meta.params,
        };
        if (!dir) {
          // no local dir yet: emit the prefill as machine-readable output
          const out = {
            ok: true,
            mode: "hf-prefill",
            prefill: hfPrefill,
            files: meta.files,
            totalSize: meta.totalSize,
            next:
              "download the repo files into a directory, then re-run: " +
              `ow publish <dir> --id ${fromHf} --from-hf ${fromHf} [meta flags] --nsec ...`,
          };
          if (flag(args, "out")) {
            await writeFile(path.join(path.resolve(flag(args, "out")!), "hf-prefill.json"), JSON.stringify(out, null, 2));
          }
          process.stdout.write(JSON.stringify(out, null, 2) + "\n");
          return 0;
        }
      }
      const pieceLength = Number(flag(args, "piece-length") ?? 262144);
      if (!Number.isInteger(pieceLength) || pieceLength < 512) {
        throw new Error("publish: --piece-length must be an integer >= 512");
      }
      const seeders = flag(args, "seeders");
      const leechers = flag(args, "leechers");
      if (seeders !== undefined && (!/^\d+$/.test(seeders) || seeders === "true")) {
        throw new Error("publish: --seeders must be a non-negative integer");
      }
      if (leechers !== undefined && (!/^\d+$/.test(leechers) || leechers === "true")) {
        throw new Error("publish: --leechers must be a non-negative integer");
      }
      const relays = relayList(args);
      return await runPublish(
        {
          dir,
          modelId: modelId ?? hfPrefill?.modelId ?? "",
          title: flag(args, "title") ?? hfPrefill?.title,
          license: flag(args, "license") ?? hfPrefill?.license,
          architecture: flag(args, "arch") ?? hfPrefill?.architecture,
          quantization: flag(args, "quant"),
          params: flag(args, "params") ?? hfPrefill?.params,
          description: flag(args, "description"),
          relays: relays.length > 0 ? relays : envRelays(),
          nsec: nsec ?? "",
          webSeeds: flagAll(args, "webseed"),
          pieceLength,
          seeders: seeders !== undefined && seeders !== "true" ? Number(seeders) : undefined,
          leechers: leechers !== undefined && leechers !== "true" ? Number(leechers) : undefined,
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
    case "hf-import": {
      const modelId = args.positional[0];
      if (!modelId) throw new Error(USAGE);
      const meta = await fetchHfModel(modelId);
      const out = { ok: true, ...meta };
      if (flag(args, "out")) {
        await writeFile(
          path.join(path.resolve(flag(args, "out")!), "hf-import.json"),
          JSON.stringify(out, null, 2),
        );
      }
      process.stdout.write(JSON.stringify(out, null, 2) + "\n");
      return 0;
    }
    case "comment": {
      const modelId = args.positional[0];
      if (!modelId) throw new Error(USAGE);
      const nsec = flag(args, "nsec") ?? process.env.OW_NSEC;
      if (!nsec) throw new Error("comment: --nsec nsec1... or OW_NSEC env is required");
      const relays = relayList(args);
      return await runComment(
        { modelId, relays: relays.length > 0 ? relays : envRelays(), nsec, content: flag(args, "content") ?? "" },
        (s) => process.stdout.write(s),
      );
    }
    case "seed-status": {
      const modelId = args.positional[0];
      if (!modelId) throw new Error(USAGE);
      const nsec = flag(args, "nsec") ?? process.env.OW_NSEC;
      if (!nsec) throw new Error("seed-status: --nsec nsec1... or OW_NSEC env is required");
      const relays = relayList(args);
      return await runSeedStatus(
        {
          modelId,
          relays: relays.length > 0 ? relays : envRelays(),
          nsec,
          seeding: flag(args, "seeding") !== "false" && args.flags.get("no-seeding") === undefined,
          content: flag(args, "content"),
        },
        (s) => process.stdout.write(s),
      );
    }
    case "report": {
      const modelId = args.positional[0];
      if (!modelId) throw new Error(USAGE);
      const nsec = flag(args, "nsec") ?? process.env.OW_NSEC;
      if (!nsec) throw new Error("report: --nsec nsec1... or OW_NSEC env is required");
      const relays = relayList(args);
      return await runReport(
        {
          modelId,
          relays: relays.length > 0 ? relays : envRelays(),
          nsec,
          type: flag(args, "type") ?? "",
          content: flag(args, "content"),
        },
        (s) => process.stdout.write(s),
      );
    }
    case "torznab": {
      const port = Number(flag(args, "port") ?? 9117);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("torznab: --port must be an integer 1-65535");
      }
      const relays = relayList(args);
      if (relays.length === 0) throw new Error("torznab: --relay ws://a or --relays a,b is required");
      const json = args.flags.get("json") !== undefined;
      const host = flag(args, "host") ?? "127.0.0.1";
      const handle = await runTorznabServer({ port, host, relays, json });
      process.stdout.write(
        JSON.stringify({ ok: true, torznab: handle.url, relays, json, note: "Ctrl-C to stop" }) + "\n",
      );
      // keep the process alive; the http server holds the event loop
      return new Promise<number>(() => {});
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
