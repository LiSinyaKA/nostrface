/**
 * Local BitTorrent tracker for tests (bittorrent-tracker server, HTTP + UDP,
 * no WebSocket/stats). Tests must never touch public trackers or the DHT.
 */

// @ts-expect-error -- bittorrent-tracker ships no types
import { Server } from "bittorrent-tracker";
import { randomBytes } from "node:crypto";

export interface LocalTracker {
  http: string;
  udp: string;
  server: any;
  close(): Promise<void>;
}

export async function startLocalTracker(): Promise<LocalTracker> {
  const server = new Server({ http: true, udp: true, ws: false, stats: false, trustProxy: false });
  server.on("error", () => {});
  server.on("warning", () => {});
  await new Promise<void>((resolve) => {
    server.listen({ http: 0, udp: 0 }, { http: "127.0.0.1", udp: "127.0.0.1", udp6: "::1" }, () => resolve());
  });
  const httpPort = server.http.address().port;
  const udpPort = server.udp4.address().port;
  return {
    http: `http://127.0.0.1:${httpPort}/announce`,
    udp: `udp://127.0.0.1:${udpPort}`,
    server,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function enc(buf: Buffer): string {
  return [...buf].map((b) => "%" + b.toString(16).padStart(2, "0")).join("");
}

/** Fake a peer announce over HTTP (left=0 → seeder, else leecher). */
export async function fakeAnnounce(
  trackerHttp: string,
  infoHashHex: string,
  opts: { seeder: boolean; port?: number; completed?: boolean },
): Promise<void> {
  const q = [
    "info_hash=" + enc(Buffer.from(infoHashHex, "hex")),
    "peer_id=" + enc(randomBytes(20)),
    "port=" + (opts.port ?? 6881 + Math.floor(Math.random() * 1000)),
    "uploaded=0",
    "downloaded=0",
    "left=" + (opts.seeder ? 0 : 1000),
    "compact=1",
    "event=" + (opts.completed ? "completed" : "started"),
  ].join("&");
  const res = await fetch(trackerHttp + "?" + q);
  if (!res.ok) throw new Error("announce failed: " + res.status);
  await res.arrayBuffer();
}
