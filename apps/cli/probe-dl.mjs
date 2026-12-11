// Plain-node probe of the download flow (publish with webseed -> download).
import { WebSocketServer } from "ws";
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { generateSecretKey, nip19 } from "nostr-tools";
import { mkdtemp, writeFile, mkdir, readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import path from "node:path";

import { runPublish } from "./dist/publish.js";
import { runDownload } from "./dist/download.js";

const base = path.join(process.cwd(), ".tmp");
await mkdir(base, { recursive: true });
const dir = await mkdtemp(path.join(base, "probe-dl-"));
const seedDir = await mkdtemp(path.join(base, "probe-seed-"));

for (const d of [dir, seedDir]) {
  await writeFile(path.join(d, "model.gguf"), randomBytes(256 * 1024));
  await writeFile(path.join(d, "config.json"), '{"model_type":"test"}');
  await mkdir(path.join(d, "sub"), { recursive: true });
  await writeFile(path.join(d, "sub", "notes.txt"), "hello\n");
}

// ws relay
const store = [];
const wss = new WebSocketServer({ port: 0 });
wss.on("connection", (ws) => {
  ws.on("message", (data) => {
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return; }
    if (!Array.isArray(msg)) return;
    const [type, ...rest] = msg;
    if (type === "EVENT") { store.push(rest[0]); ws.send(JSON.stringify(["OK", rest[0].id, true, ""])); }
    else if (type === "REQ") {
      for (const ev of store) {
        const f = rest[1] ?? {};
        if (f.kinds && !f.kinds.includes(ev.kind)) continue;
        if (f["#d"]) {
          const d = ev.tags.find((t) => t[0] === "d")?.[1] ?? "";
          if (!f["#d"].includes(d)) continue;
        }
        ws.send(JSON.stringify(["EVENT", rest[0], ev]));
      }
      ws.send(JSON.stringify(["EOSE", rest[0]]));
    }
  });
});
await new Promise((r) => wss.on("listening", r));
const relayUrl = "ws://127.0.0.1:" + wss.address().port;

// static server with Range
const server = createServer((req, res) => {
  const rel = decodeURIComponent((req.url ?? "/").split("?")[0]).replace(/^\/+/, "");
  const filePath = path.join(seedDir, rel);
  let st;
  try { st = statSync(filePath); } catch { res.writeHead(404); res.end(); return; }
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d+)-/.exec(range);
    if (m) {
      const start = Number(m[1]);
      if (start >= st.size) { res.writeHead(416); res.end(); return; }
      res.writeHead(206, {
        "Content-Range": `bytes ${start}-${st.size - 1}/${st.size}`,
        "Content-Length": String(st.size - start),
      });
      createReadStream(filePath, { start }).pipe(res);
      return;
    }
  }
  res.writeHead(200, { "Content-Length": String(st.size) });
  createReadStream(filePath).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const seedUrl = "http://127.0.0.1:" + server.address().port + "/";

let pubOut = "";
await runPublish(
  {
    dir,
    modelId: "acme/probe-dl",
    relays: [relayUrl],
    nsec: nip19.nsecEncode(generateSecretKey()),
    webSeeds: [seedUrl],
    pieceLength: 4096,
  },
  (s) => { pubOut += s; },
);
const pub = JSON.parse(pubOut);
console.log("published, webSeeds:", pub.event?.tags?.find((t) => t[0] === "w")?.[1] ?? "(none)");

const outDir = await mkdtemp(path.join(base, "probe-out-"));
let dOut = "";
const code = await runDownload(
  { modelId: "acme/probe-dl", dir: outDir, relays: [relayUrl] },
  (s) => { dOut += s; },
);
console.log("download code=", code);
console.log(dOut);
wss.close();
server.close();
process.exit(0);