import { describe, it, expect, beforeEach, afterEach } from "vitest";
import http from "node:http";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { generateSecretKey } from "nostr-tools";
import { startRelay, type RelayHandle } from "@nostrface/relay";
import {
  createHybridTorrent,
  createModelEvent,
  RelayPool,
  suggestPieceLength,
} from "@nostrface/core/node";

import { pickGgufFile, runModel } from "../src/run.js";
import { parseArgs } from "../src/args.js";

async function startStaticSeed(files: Record<string, string>): Promise<{ url: string; close: () => Promise<void> }> {
  const srv = http.createServer((req, res) => {
    const rel = decodeURIComponent((req.url ?? "/").replace(/^\/+/, ""));
    if (rel in files) {
      const buf = Buffer.from(files[rel], "utf8");
      res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": buf.length });
      res.end(buf);
    } else {
      res.writeHead(404);
      res.end("not found");
    }
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const addr = srv.address() as { port: number };
  return {
    url: `http://127.0.0.1:${addr.port}/`,
    close: () => new Promise<void>((r) => srv.close(() => r())),
  };
}

async function publishModel(
  relayUrl: string,
  sk: Uint8Array,
  modelId: string,
  fileMap: Record<string, string>,
  opts: { formats?: string[]; flatWebSeed?: string; type?: "model" | "dataset" } = {},
) {
  const stage = await mkdtemp(path.join(os.tmpdir(), "nf-run-pub-"));
  try {
    const entries: { path: string; source: string; length: number }[] = [];
    let totalSize = 0;
    for (const [rel, body] of Object.entries(fileMap)) {
      const abs = path.join(stage, rel);
      await mkdir(path.dirname(abs), { recursive: true });
      await writeFile(abs, body, "utf8");
      const buf = Buffer.from(body, "utf8");
      entries.push({ path: rel, source: abs, length: buf.length });
      totalSize += buf.length;
    }
    const tail = modelId.split("/").pop() ?? modelId;
    const built = await createHybridTorrent({
      name: tail,
      pieceLength: suggestPieceLength(totalSize),
      files: entries,
      sha256: true,
    });
    const ev = createModelEvent(
      {
        title: tail,
        modelId,
        type: opts.type ?? "model",
        infoHashHex: built.infoHashV1,
        infoHashV2Hex: built.infoHashV2,
        totalSize,
        formats: opts.formats ?? ["gguf"],
        flatWebSeeds: opts.flatWebSeed ? [opts.flatWebSeed] : undefined,
        files: built.files.map((f) => ({ name: f.path, size: f.length, sha256: f.sha256! })),
      },
      sk,
    );
    const pool = new RelayPool([relayUrl]);
    await pool.connect();
    await pool.publish(ev);
    pool.close();
    return { infoHashV1: built.infoHashV1, event: ev };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

describe("nf run", () => {
  let tmp: string;
  let relay: RelayHandle;
  let sk: Uint8Array;

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "nf-run-"));
    relay = await startRelay(0, "127.0.0.1");
    sk = generateSecretKey();
  });

  afterEach(async () => {
    await relay.close();
    await rm(tmp, { recursive: true, force: true });
  });

  it("picks preferred GGUF (skips mmproj, prefers Q4_K_M / first split) and parses `--` extra args", () => {
    expect(
      pickGgufFile([
        { name: "mmproj-model-f16.gguf", size: 800_000 },
        { name: "model-Q8_0.gguf", size: 9_000_000 },
        { name: "model-Q4_K_M.gguf", size: 4_500_000 },
      ]),
    ).toBe("model-Q4_K_M.gguf");

    expect(
      pickGgufFile([
        { name: "big-00002-of-00002.gguf", size: 5_000_000 },
        { name: "big-00001-of-00002.gguf", size: 4_000_000 },
      ]),
    ).toBe("big-00001-of-00002.gguf");

    const parsed = parseArgs(["org/m", "--port", "9090", "--chat", "--", "-ngl", "99", "-c", "8192"]);
    expect(parsed.positional).toEqual(["org/m"]);
    expect(parsed.extra).toEqual(["-ngl", "99", "-c", "8192"]);
  });

  it("pulls from WebSeed, SHA-256 verifies before load, and launches llama-server", async () => {
    const files = {
      "model-Q4_K_M.gguf": "VERIFIED-GGUF-WEIGHTS-BYTES-1234567890",
      "README.md": "# Mini GGUF",
    };
    const seed = await startStaticSeed(files);
    try {
      await publishModel(relay.url, sk, "Lab/Mini-GGUF", files, { flatWebSeed: seed.url });

      const cacheDir = path.join(tmp, "cache");
      const spawned: { cmd: string; args: string[] }[] = [];
      let out = "";
      const rc = await runModel(
        {
          target: "Lab/Mini-GGUF",
          dir: cacheDir,
          relays: [relay.url],
          noP2p: true,
          port: 8899,
          extraArgs: ["-ngl", "99"],
          whichFn: (bin) => bin === "llama-server",
          spawnFn: async (cmd, args) => {
            spawned.push({ cmd, args });
            return 0;
          },
        },
        (s) => {
          out += s;
        },
      );
      expect(rc).toBe(0);
      const json = JSON.parse(out);
      expect(json.ok).toBe(true);
      expect(json.verified).toBe(true);
      expect(json.cached).toBe(false);
      expect(json.runtime).toBe("llama-server");
      expect(json.endpoint).toBe("http://127.0.0.1:8899/v1");
      expect(spawned).toEqual([
        {
          cmd: "llama-server",
          args: [
            "-m",
            path.join(cacheDir, "model-Q4_K_M.gguf"),
            "--host",
            "127.0.0.1",
            "--port",
            "8899",
            "-ngl",
            "99",
          ],
        },
      ]);

      // Second run hits verified disk cache directly without re-downloading!
      let out2 = "";
      const rc2 = await runModel(
        {
          target: "Lab/Mini-GGUF",
          dir: cacheDir,
          relays: [relay.url],
          whichFn: (bin) => bin === "llama-server",
          spawnFn: async () => 0,
        },
        (s) => {
          out2 += s;
        },
      );
      expect(rc2).toBe(0);
      expect(JSON.parse(out2).cached).toBe(true);
    } finally {
      await seed.close();
    }
  });

  it("REFUSES to boot any runtime when cached weights are tampered on disk", async () => {
    const files = { "model.gguf": "CLEAN-ORIGINAL-WEIGHTS-PAYLOAD" };
    await publishModel(relay.url, sk, "Lab/TamperGuard", files);

    const cacheDir = path.join(tmp, "tampered-cache");
    await mkdir(cacheDir, { recursive: true });
    await writeFile(path.join(cacheDir, "model.gguf"), "POISONED-TAMPERED-WEIGHTS-DATA", "utf8");

    let spawned = false;
    let out = "";
    const rc = await runModel(
      {
        target: "Lab/TamperGuard",
        dir: cacheDir,
        relays: [relay.url],
        whichFn: () => true,
        spawnFn: async () => {
          spawned = true;
          return 0;
        },
      },
      (s) => {
        out += s;
      },
    );
    expect(rc).toBe(1);
    expect(spawned).toBe(false);
    const json = JSON.parse(out);
    expect(json.ok).toBe(false);
    expect(json.verified).toBe(false);
    expect(json.tampered).toHaveLength(1);
  });

  it("supports infohash lookup and auto-selects mlx_lm.server for MLX repos", async () => {
    const files = {
      "config.json": '{"model_type":"qwen2"}',
      "model.safetensors": "MLX-SAFETENSORS-PAYLOAD",
    };
    const { infoHashV1 } = await publishModel(relay.url, sk, "Lab/Qwen-MLX-4bit", files, {
      formats: ["safetensors", "mlx"],
    });

    let out = "";
    const rc = await runModel(
      {
        target: infoHashV1,
        dir: path.join(tmp, "mlx-cache"),
        relays: [relay.url],
        dryRun: true,
        port: 8123,
        whichFn: (bin) => bin === "mlx_lm.server",
      },
      (s) => {
        out += s;
      },
    );
    expect(rc).toBe(0);
    const json = JSON.parse(out);
    expect(json.ok).toBe(true);
    expect(json.runtime).toBe("mlx-lm");
    expect(json.endpoint).toBe("http://127.0.0.1:8123/v1");
    expect(json.command[0]).toBe("mlx_lm.server");
  });
});
