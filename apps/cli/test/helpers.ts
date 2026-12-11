/**
 * Test helpers: temp fixture dirs, a minimal in-process nostr relay,
 * a static HTTP server with Range support, and a tiny bencode decoder.
 */

import { createReadStream, statSync } from "node:fs";
import { mkdtemp, writeFile, mkdir } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import path from "node:path";

import { WebSocketServer } from "ws";
import type { Event } from "nostr-tools";

/** Create a temp fixture dir under the package cwd (never /tmp). */
export async function makeFixtureDir(prefix: string): Promise<string> {
  const base = path.join(process.cwd(), ".tmp");
  await mkdir(base, { recursive: true });
  const dir = await mkdtemp(path.join(base, prefix + "-"));
  return dir;
}

/** Write a small model directory: model.gguf, config.json, sub/notes.txt.
 *  Content is deterministic so two calls produce byte-identical dirs
 *  (web-seed downloads must match the published hashes). */
export async function writeModelDir(dir: string): Promise<string[]> {
  const gguf = Buffer.alloc(256 * 1024);
  for (let i = 0; i < gguf.length; i += 4096) gguf.writeUInt32BE(i >>> 12, i);
  const config = JSON.stringify({ model_type: "test", layers: 4 }, null, 2);
  const notes = "hello openweights\n";
  await writeFile(path.join(dir, "model.gguf"), gguf);
  await writeFile(path.join(dir, "config.json"), config);
  await mkdir(path.join(dir, "sub"), { recursive: true });
  await writeFile(path.join(dir, "sub", "notes.txt"), notes);
  return ["model.gguf", "config.json", path.join("sub", "notes.txt")];
}

export interface TestRelay {
  url: string;
  store: Event[];
  close: () => Promise<void>;
}

/** Minimal nostr relay: stores EVENTs, answers REQ by kinds/#d filter. */
export async function startTestRelay(): Promise<TestRelay> {
  const store: Event[] = [];
  const wss = new WebSocketServer({ port: 0 });
  wss.on("connection", (ws) => {
    ws.on("message", (data) => {
      let msg: unknown;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (!Array.isArray(msg)) return;
      const [type, ...rest] = msg as [string, ...unknown[]];
      if (type === "EVENT" && rest[0] && typeof rest[0] === "object") {
        const ev = rest[0] as Event;
        store.push(ev);
        ws.send(JSON.stringify(["OK", ev.id, true, ""]));
      } else if (type === "REQ" && typeof rest[0] === "string") {
        const subId = rest[0];
        const filter = (rest[1] ?? {}) as { kinds?: number[]; "#d"?: string[] };
        for (const ev of store) {
          if (filter.kinds && !filter.kinds.includes(ev.kind)) continue;
          if (filter["#d"]) {
            const d = ev.tags.find((t) => t[0] === "d")?.[1] ?? "";
            if (!filter["#d"].includes(d)) continue;
          }
          ws.send(JSON.stringify(["EVENT", subId, ev]));
        }
        ws.send(JSON.stringify(["EOSE", subId]));
      }
    });
  });
  await new Promise<void>((resolve) => wss.on("listening", () => resolve()));
  const addr = wss.address();
  if (typeof addr === "string") throw new Error("unexpected ws address");
  return {
    url: "ws://127.0.0.1:" + addr.port,
    store,
    close: () =>
      new Promise<void>((resolve) => {
        wss.close(() => resolve());
      }),
  };
}

export interface TestServer {
  url: string;
  close: () => Promise<void>;
}

/** Static HTTP server with single Range (bytes=N-) support for resume tests. */
export async function startStaticServer(root: string): Promise<TestServer> {
  const server: Server = createServer((req, res) => {
    const rel = decodeURIComponent((req.url ?? "/").split("?")[0]).replace(/^\/+/, "");
    const filePath = path.join(root, rel);
    if (!filePath.startsWith(path.resolve(root))) {
      res.writeHead(403);
      res.end();
      return;
    }
    let st;
    try {
      st = statSync(filePath);
    } catch {
      res.writeHead(404);
      res.end();
      return;
    }
    const range = req.headers.range;
    if (range) {
      const m = /^bytes=(\d+)-/.exec(range);
      if (m) {
        const start = Number(m[1]);
        if (start >= st.size) {
          res.writeHead(416);
          res.end();
          return;
        }
        res.writeHead(206, {
          "Content-Range": "bytes " + start + "-" + (st.size - 1) + "/" + st.size,
          "Content-Length": String(st.size - start),
        });
        createReadStream(filePath, { start }).pipe(res);
        return;
      }
    }
    res.writeHead(200, { "Content-Length": String(st.size) });
    createReadStream(filePath).pipe(res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  if (addr === null || typeof addr === "string") throw new Error("unexpected server address");
  return {
    url: "http://127.0.0.1:" + addr.port,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

/** Minimal bencode decoder (test-only, for reading .torrent files). */
export function bdecode(buf: Buffer): unknown {
  let i = 0;
  function decodeString(): string {
    const colon = buf.indexOf(0x3a, i);
    if (colon < 0) throw new Error("bdecode: malformed string length prefix");
    const len = Number(buf.subarray(i, colon).toString());
    if (!Number.isFinite(len) || len < 0) throw new Error("bdecode: invalid string length");
    i = colon + 1 + len;
    return buf.subarray(colon + 1, i).toString();
  }
  function decode(): unknown {
    const c = buf[i];
    if (c === 0x64) {
      i++;
      const obj: Record<string, unknown> = {};
      while (buf[i] !== 0x65) {
        const key = decodeString();
        obj[key] = decode();
      }
      i++;
      return obj;
    }
    if (c === 0x6c) {
      i++;
      const arr: unknown[] = [];
      while (buf[i] !== 0x65) arr.push(decode());
      i++;
      return arr;
    }
    if (c === 0x69) {
      i++;
      const end = buf.indexOf(0x65, i);
      if (end < 0) throw new Error("bdecode: unterminated integer");
      const n = Number(buf.subarray(i, end).toString());
      i = end + 1;
      return n;
    }
    return decodeString();
  }
  return decode();
}
