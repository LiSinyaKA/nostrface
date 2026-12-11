/**
 * ow publish: stream per-file SHA-256 over a model directory, build BEP-3
 * metainfo + v1 infohash + magnet, write <name>.torrent, sign a NIP-35
 * kind-2003 event and publish to the relay pool. Files are never loaded
 * whole into memory: sizes come from stat() and SHA-256 is streamed.
 */

import { readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  RelayPool,
  buildTorrent,
  createModelEvent,
  sha256File,
} from "@openweights/core/node";

import { decodeSecretKey } from "./nsec.js";

export interface PublishInput {
  dir: string;
  modelId: string;
  title?: string;
  license?: string;
  architecture?: string;
  quantization?: string;
  params?: string;
  description?: string;
  relays: string[];
  nsec: string;
  webSeeds: string[];
  pieceLength: number;
  seeders?: number;
  leechers?: number;
  outDir?: string;
}

export interface PublishFileResult {
  name: string;
  size: number;
  sha256: string;
}

export interface PublishResult {
  ok: true;
  modelId: string;
  name: string;
  infoHash: string;
  magnet: string;
  torrentPath: string;
  files: PublishFileResult[];
  event: unknown;
  publish:
    | { skipped: true }
    | { accepted: boolean; acceptedBy: string[]; rejectedBy: string[] };
}

interface DirEntry {
  rel: string;
  size: number;
}

export async function walkFiles(root: string): Promise<DirEntry[]> {
  const out: DirEntry[] = [];
  const rootName = path.basename(root);
  async function walk(abs: string, rel: string): Promise<void> {
    const entries = await readdir(abs, { withFileTypes: true });
    for (const ent of entries) {
      const childRel = rel ? rel + "/" + ent.name : ent.name;
      const childAbs = path.join(abs, ent.name);
      if (ent.isDirectory()) {
        await walk(childAbs, childRel);
        continue;
      }
      if (!ent.isFile()) continue;
      if (childRel === rootName + ".torrent") continue;
      if (childRel.endsWith(".torrent.part")) continue;
      const st = await stat(childAbs);
      out.push({ rel: childRel, size: st.size });
    }
  }
  await walk(root, "");
  out.sort((a, b) => a.rel.localeCompare(b.rel));
  return out;
}

export async function runPublish(
  input: PublishInput,
  write: (s: string) => void = (s) => process.stdout.write(s),
): Promise<number> {
  const root = path.resolve(input.dir);
  const st = await stat(root);
  if (!st.isDirectory()) {
    throw new Error("publish: not a directory: " + input.dir);
  }

  const entries = await walkFiles(root);
  if (entries.length === 0) {
    throw new Error("publish: no files in " + input.dir);
  }

  const files: PublishFileResult[] = [];
  for (const e of entries) {
    const abs = path.join(root, e.rel);
    const sha256 = await sha256File(abs);
    files.push({ name: e.rel, size: e.size, sha256 });
  }

  const name = path.basename(root);
  const torrent = buildTorrent({
    name,
    files: files.map((f) => ({ path: f.name, length: f.size })),
    pieceLength: input.pieceLength,
    urlList: input.webSeeds,
    comment: "OpenWeights publish " + input.modelId,
    "created by": "ow-cli/0.2.0",
  });

  const outDir = input.outDir ? path.resolve(input.outDir) : root;
  const torrentPath = path.join(outDir, name + ".torrent");
  await writeFile(torrentPath, torrent.metainfo);

  const secret = decodeSecretKey(input.nsec);
  const event = createModelEvent(
    {
      title: input.title ?? name,
      modelId: input.modelId,
      infoHashHex: torrent.infoHashHex,
      license: input.license,
      architecture: input.architecture,
      quantization: input.quantization,
      params: input.params,
      description: input.description,
      files: files.map((f) => ({ name: f.name, size: f.size, sha256: f.sha256 })),
      webSeeds: input.webSeeds,
      seeders: input.seeders,
      leechers: input.leechers,
    },
    secret,
  );

  let publish: PublishResult["publish"] = { skipped: true };
  if (input.relays.length > 0) {
    const pool = new RelayPool(input.relays, { timeoutMs: 8000 });
    try {
      await pool.connect();
      publish = await pool.publish(event);
    } finally {
      pool.close();
    }
  }

  const result: PublishResult = {
    ok: true,
    modelId: input.modelId,
    name,
    infoHash: torrent.infoHashHex,
    magnet: torrent.magnet,
    torrentPath,
    files,
    event,
    publish,
  };
  write(JSON.stringify(result, null, 2) + "\n");
  return 0;
}
