/**
 * Cloudflare Worker entrypoint for nostrface.co.
 *
 * Serves static SPA assets from env.ASSETS while adding:
 *  - Edge-cached /api/stats.json and /api/catalog.json (backed by relay.nostrface.co)
 *  - Live /llms.txt for AI agents & crawlers
 *  - Dynamic /robots.txt and /sitemap.xml
 *  - Streaming HTMLRewriter SSR content inside <div id="root"> on /, /discover,
 *    /swarm, and /model/:infohash (plus per-model <title>/OG meta tags) so bots,
 *    curl, search engines, and AI fetchers see the live catalog with zero JS needed.
 */

interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

import {
  renderCliSsr,
  renderDiscoverSsr,
  renderDonateSsr,
  renderHomeSsr,
  renderModelSsr,
  renderPrivacySsr,
  renderSwarmSsr,
  renderTermsSsr,
} from "./ssr-html.mjs";

interface Env {
  ASSETS: AssetsBinding;
}

interface ArchiveSummary {
  modelId: string;
  title: string;
  type: "model" | "dataset";
  infoHashHex: string;
  infoHashV2: string | null;
  totalSize: number;
  formats: string[];
  license: string | null;
  architecture: string | null;
  quantization: string | null;
  params: string | null;
  filesCount: number;
  seeders: number;
  leechers: number;
  pullCmd: string;
  url: string;
  createdAt: number;
}

interface RelayStats {
  generatedAt: number;
  totalArchives: number;
  models: number;
  datasets: number;
  totalBytes: number;
  seeders: number;
  leechers: number;
  endangered: number;
  verifiedCount: number;
  topArchives: ArchiveSummary[];
  archives: ArchiveSummary[];
}

const RELAY_ORIGIN = "https://relay.nostrface.co";
const ONION_HOST = "nostrfacer765mwwdv5rktad4zxdbs33x3d2bbnxpkd4juk4f6v5ityd.onion";
const ONION_URL = `http://${ONION_HOST}/`;
const ONION_RELAY = `ws://${ONION_HOST}/relay`;

function humanSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let v = bytes;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${v >= 100 || u === 0 ? Math.round(v) : v.toFixed(1)} ${units[u]}`;
}

async function fetchRelayJson<T>(
  path: "/stats.json" | "/snapshot.json",
  ttlSeconds = 60,
): Promise<T | null> {
  const targetUrl = `${RELAY_ORIGIN}${path}`;
  try {
    const res = await fetch(targetUrl, {
      cf: { cacheTtl: ttlSeconds, cacheEverything: true },
      headers: { Accept: "application/json" },
    } as RequestInit);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function buildLlmsTxt(stats: RelayStats | null): string {
  const lines: string[] = [
    "# NostrFace (https://nostrface.co)",
    "",
    "> Uncensorable open-weight AI model & dataset archive indexed via cryptographically signed Nostr kind:2003 events and distributed peer-to-peer over BEP-52 hybrid BitTorrent v1+v2 swarms and HTTP WebSeeds.",
    "",
    "- Canonical Web: https://nostrface.co",
    "- Default Nostr Relay (WebSocket): wss://relay.nostrface.co",
    `- Tor v3 .onion Mirror: ${ONION_URL}`,
    `- Tor v3 .onion Relay: ${ONION_RELAY}`,
    "- Source Code (MIT): https://github.com/nostrface/nostrface",
    "- Support / Donate: https://pwa.cash/s/xbtoshi",
    "- X: https://x.com/nostrface",
    "",
    "## Live Network Stats",
  ];

  if (stats) {
    lines.push(
      `- Total Indexed Archives: ${stats.totalArchives} (${stats.models} models, ${stats.datasets} datasets)`,
      `- Total Indexed Payload: ${humanSize(stats.totalBytes)}`,
      `- Active Swarm Peers: ${stats.seeders} seeders / ${stats.leechers} leechers`,
      `- SHA-256 Verified Manifests: ${stats.verifiedCount}/${stats.totalArchives}`,
      `- Endangered Archives (<3 seeders): ${stats.endangered}`,
      `- Snapshot Updated: ${new Date(stats.generatedAt * 1000).toISOString()}`,
    );
  } else {
    lines.push("- Live relay stats temporarily unavailable; query wss://relay.nostrface.co directly.");
  }

  lines.push(
    "",
    "## Machine-Readable Endpoints",
    "- GET https://nostrface.co/api/stats.json — Live catalog counts and parsed archive summaries",
    "- GET https://nostrface.co/api/catalog.json — Raw cryptographically signed Nostr kind:2003 & kind:2005 events",
    "- GET https://nostrface.co/sitemap.xml — Full index of model & dataset pages",
    "- WSS wss://relay.nostrface.co — Live Nostr NIP-01 / NIP-35 WebSocket relay",
    "",
    "## CLI Quickstart (`nf` and `nf-relay`)",
    "```sh",
    "curl -fsSL https://nostrface.co/install.sh | sh",
    "nf search \"qwen\"",
    "nf pull Qwen/Qwen4-35B-A3B --seed",
    "nf cross-seed --auto --daemon",
    "nf seed-hf-cache --publish --nsec $NF_NSEC",
    "```",
  );

  if (stats && stats.topArchives.length > 0) {
    lines.push("", "## Top Active Archives (Models & Datasets)");
    for (const a of stats.topArchives.slice(0, 25)) {
      const fmt = a.formats.length > 0 ? a.formats.join("/") : a.type;
      const lic = a.license ? ` · ${a.license}` : "";
      lines.push(
        `- [${a.title}](${a.url}) (${a.modelId}) — ${a.type} · ${fmt} · ${humanSize(a.totalSize)}${lic} · ${a.seeders} seeders · \`${a.pullCmd}\``,
      );
    }
  }

  return lines.join("\n") + "\n";
}

function buildSitemapXml(stats: RelayStats | null): string {
  const staticPaths = ["/", "/discover", "/search", "/swarm", "/cli", "/donate", "/privacy", "/terms"];
  const urls: string[] = staticPaths.map(
    (p) => `  <url><loc>https://nostrface.co${p}</loc></url>`,
  );
  if (stats) {
    for (const a of stats.archives) {
      const lastmod = new Date(a.createdAt * 1000).toISOString().slice(0, 10);
      urls.push(
        `  <url><loc>https://nostrface.co/model/${encodeURIComponent(a.infoHashHex)}</loc><lastmod>${lastmod}</lastmod></url>`,
      );
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === "/robots.txt") {
      const body = [
        "User-agent: *",
        "Allow: /",
        "Sitemap: https://nostrface.co/sitemap.xml",
        "# AI Agent Briefing: https://nostrface.co/llms.txt",
        "",
      ].join("\n");
      return new Response(body, {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "public, max-age=3600",
          "Onion-Location": ONION_URL,
        },
      });
    }

    if (pathname === "/llms.txt") {
      const stats = await fetchRelayJson<RelayStats>("/stats.json", 60);
      return new Response(buildLlmsTxt(stats), {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
          "Access-Control-Allow-Origin": "*",
          "Onion-Location": ONION_URL,
        },
      });
    }

    if (pathname === "/sitemap.xml") {
      const stats = await fetchRelayJson<RelayStats>("/stats.json", 300);
      return new Response(buildSitemapXml(stats), {
        headers: {
          "Content-Type": "application/xml; charset=utf-8",
          "Cache-Control": "public, max-age=300",
        },
      });
    }

    if (pathname === "/api/stats.json") {
      const stats = await fetchRelayJson<RelayStats>("/stats.json", 60);
      if (!stats) {
        return new Response(JSON.stringify({ error: "relay_unavailable" }), {
          status: 503,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        });
      }
      return new Response(JSON.stringify(stats), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
          "Access-Control-Allow-Origin": "*",
        },
      });
    }

    if (pathname === "/api/catalog.json") {
      const snap = await fetchRelayJson<unknown>("/snapshot.json", 60);
      if (!snap) {
        return new Response(JSON.stringify({ error: "relay_unavailable" }), {
          status: 503,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        });
      }
      return new Response(JSON.stringify(snap), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
          "Access-Control-Allow-Origin": "*",
        },
      });
    }

    // Serve SPA HTML with live SSR fallback content inside <div id="root">
    const assetRes = await env.ASSETS.fetch(request);
    const contentType = assetRes.headers.get("content-type") ?? "";
    const headers = new Headers(assetRes.headers);
    headers.set("Onion-Location", ONION_URL);

    if (!contentType.includes("text/html")) {
      return new Response(assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      });
    }

    const stats = await fetchRelayJson<RelayStats>("/stats.json", 60);
    const ssrOpts = {
      isOnion: false,
      onionHost: ONION_HOST,
      relayUrl: "wss://relay.nostrface.co",
    };

    const modelMatch = pathname.match(/^\/model\/([0-9a-f]{40,64})\/?$/i);
    const matchedModel =
      modelMatch && stats
        ? stats.archives.find(
            (a) =>
              a.infoHashHex.toLowerCase() === modelMatch[1].toLowerCase() ||
              a.infoHashV2?.toLowerCase() === modelMatch[1].toLowerCase(),
          )
        : undefined;

    const cleanPath = pathname.replace(/\/+$/, "") || "/";
    const query = url.searchParams.get("q") ?? "";

    let pageTitle = stats
      ? `NostrFace — ${stats.totalArchives} Uncensorable Open-Weight AI Archives (${humanSize(stats.totalBytes)})`
      : "NostrFace — Uncensorable Open-Weight AI Archive";
    let pageDesc = stats
      ? `${stats.models} open models & ${stats.datasets} datasets (${humanSize(stats.totalBytes)}, ${stats.seeders} live seeders) indexed on Nostr relays — SHA-256 verified, zero central server, no takedowns.`
      : "Uncensorable open-weight AI model & dataset archive on Nostr (kind:2003) + BitTorrent v1+v2.";
    let fallbackHtml: string;

    if (matchedModel) {
      pageTitle = `${matchedModel.title} (${humanSize(matchedModel.totalSize)}) — NostrFace`;
      pageDesc = `Download ${matchedModel.modelId} (${humanSize(matchedModel.totalSize)}, ${matchedModel.seeders} seeders) via BitTorrent v1+v2 & HTTP WebSeeds: ${matchedModel.pullCmd}`;
      fallbackHtml = renderModelSsr(matchedModel, ssrOpts);
    } else if (cleanPath === "/discover" || cleanPath === "/search") {
      if (stats) {
        pageTitle = `Discover ${stats.totalArchives} Open-Weight AI Archives (${humanSize(stats.totalBytes)}) — NostrFace`;
      }
      fallbackHtml = renderDiscoverSsr(stats, ssrOpts, query);
    } else if (cleanPath === "/swarm") {
      pageTitle = "Swarm Health & Seeding — NostrFace";
      fallbackHtml = renderSwarmSsr(stats, ssrOpts);
    } else if (cleanPath === "/cli") {
      pageTitle = "nf CLI & Self-Hosted Relay — NostrFace";
      fallbackHtml = renderCliSsr(ssrOpts);
    } else if (cleanPath === "/donate" || cleanPath === "/donation") {
      pageTitle = "Donate — NostrFace";
      fallbackHtml = renderDonateSsr(ssrOpts);
    } else if (cleanPath === "/privacy") {
      pageTitle = "Privacy Policy — NostrFace";
      fallbackHtml = renderPrivacySsr(ssrOpts);
    } else if (cleanPath === "/terms") {
      pageTitle = "Terms of Use — NostrFace";
      fallbackHtml = renderTermsSsr(ssrOpts);
    } else {
      fallbackHtml = renderHomeSsr(stats, ssrOpts);
    }

    const rewriter = new HTMLRewriter()
      .on("title", {
        element(el) {
          el.setInnerContent(pageTitle);
        },
      })
      .on('meta[name="description"]', {
        element(el) {
          el.setAttribute("content", pageDesc);
        },
      })
      .on('meta[property="og:title"]', {
        element(el) {
          el.setAttribute("content", pageTitle);
        },
      })
      .on('meta[property="og:description"]', {
        element(el) {
          el.setAttribute("content", pageDesc);
        },
      })
      .on('meta[name="twitter:title"]', {
        element(el) {
          el.setAttribute("content", pageTitle);
        },
      })
      .on('meta[name="twitter:description"]', {
        element(el) {
          el.setAttribute("content", pageDesc);
        },
      })
      .on("div#root", {
        element(el) {
          el.setInnerContent(`<noscript>${fallbackHtml}</noscript>`, { html: true });
        },
      });

    headers.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    return rewriter.transform(
      new Response(assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      }),
    );
  },
};
