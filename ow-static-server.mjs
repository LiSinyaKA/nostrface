/** Tiny static HTTP server with single Range (bytes=N-) support for e2e web seeds. */
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] ?? ".");
const port = Number(process.argv[3] ?? 8099);
const server = createServer((req, res) => {
  const rel = decodeURIComponent((req.url ?? "/").split("?")[0]).replace(/^\/+/, "");
  const filePath = path.join(root, rel);
  if (!filePath.startsWith(root)) {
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
server.listen(port, "127.0.0.1", () => {
  console.log(`ow-static listening on http://127.0.0.1:${port} root=${root}`);
});