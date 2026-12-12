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
const ONION_URL =
  "http://pwxvz4nnlzm42wvm6lc6onqwgm3gvevlyt6v4zwqbikx7qyctmtln7id.onion/";
const ONION_RELAY =
  "ws://pwxvz4nnlzm42wvm6lc6onqwgm3gvevlyt6v4zwqbikx7qyctmtln7id.onion/relay";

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

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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
    "- Maintainer X: https://x.com/xbtoshi",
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
    "nf seed-hf-cache --dry-run",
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

function renderCatalogFallbackHtml(stats: RelayStats, heading: string): string {
  const featured = stats.topArchives.slice(0, 12);
  const rows = featured
    .map(
      (a) =>
        `<li><a href="/model/${encodeURIComponent(a.infoHashHex)}"><strong>${escapeHtml(a.title)}</strong></a> (${escapeHtml(a.modelId)}) — ${escapeHtml(a.type)}, ${escapeHtml(humanSize(a.totalSize))}, ${a.seeders} seeders · <code>${escapeHtml(a.pullCmd)}</code></li>`,
    )
    .join("");

  return `<main style="max-width:960px;margin:0 auto;padding:32px 20px;font-family:monospace">
<h1>${escapeHtml(heading)}</h1>
<p>Uncensorable open-weight AI model and dataset archive indexed on decentralized Nostr relays (kind:2003) and distributed over BEP-52 hybrid BitTorrent v1+v2 swarms and HTTP WebSeeds.</p>
<p><strong>Live Network Stats:</strong> ${stats.totalArchives} archives (${stats.models} models, ${stats.datasets} datasets) · ${escapeHtml(humanSize(stats.totalBytes))} indexed · ${stats.seeders} seeders / ${stats.leechers} leechers · ${stats.endangered} endangered (&lt;3 seeders) · Default relay: <code>wss://relay.nostrface.co</code></p>
<p>Install CLI: <code>curl -fsSL https://nostrface.co/install.sh | sh</code> · API: <a href="/api/stats.json">/api/stats.json</a> · <a href="/llms.txt">/llms.txt</a></p>
<h2>Featured Archives</h2>
<ul>${rows}</ul>
<nav><a href="/discover">Discover Catalog</a> · <a href="/swarm">Swarm Telemetry</a> · <a href="/cli">CLI &amp; Node</a> · <a href="/donate">Donate</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="https://github.com/nostrface/nostrface">GitHub</a></nav>
</main>`;
}

function renderModelFallbackHtml(a: ArchiveSummary): string {
  const fmt = a.formats.length > 0 ? a.formats.join(", ") : a.type;
  return `<main style="max-width:960px;margin:0 auto;padding:32px 20px;font-family:monospace">
<p><a href="/discover">← Discover Archives</a></p>
<h1>${escapeHtml(a.title)}</h1>
<p>Model ID: <code>${escapeHtml(a.modelId)}</code> · Type: ${escapeHtml(a.type)} · Formats: ${escapeHtml(fmt)} · Size: ${escapeHtml(humanSize(a.totalSize))}${a.license ? ` · License: ${escapeHtml(a.license)}` : ""}</p>
<p>Swarm Health: ${a.seeders} seeders / ${a.leechers} leechers · Files: ${a.filesCount}</p>
<p>CLI Pull: <code>${escapeHtml(a.pullCmd)}</code></p>
<p>BitTorrent v1 Infohash: <code>btih:${escapeHtml(a.infoHashHex)}</code>${a.infoHashV2 ? ` · v2: <code>btmh:1220${escapeHtml(a.infoHashV2)}</code>` : ""}</p>
</main>`;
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
    if (!stats) {
      return new Response(assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      });
    }

    const modelMatch = pathname.match(/^\/model\/([0-9a-f]{40,64})$/i);
    const matchedModel = modelMatch
      ? stats.archives.find(
          (a) =>
            a.infoHashHex.toLowerCase() === modelMatch[1].toLowerCase() ||
            a.infoHashV2?.toLowerCase() === modelMatch[1].toLowerCase(),
        )
      : undefined;

    const pageTitle = matchedModel
      ? `${matchedModel.title} (${humanSize(matchedModel.totalSize)}) — NostrFace`
      : pathname === "/discover"
        ? `Discover ${stats.totalArchives} Open-Weight AI Archives (${humanSize(stats.totalBytes)}) — NostrFace`
        : `NostrFace — ${stats.totalArchives} Uncensorable Open-Weight AI Archives (${humanSize(stats.totalBytes)})`;

    const pageDesc = matchedModel
      ? `Download ${matchedModel.modelId} (${humanSize(matchedModel.totalSize)}, ${matchedModel.seeders} seeders) via BitTorrent v1+v2 & HTTP WebSeeds: ${matchedModel.pullCmd}`
      : `${stats.models} open models & ${stats.datasets} datasets (${humanSize(stats.totalBytes)}, ${stats.seeders} live seeders) indexed on Nostr relays — SHA-256 verified, zero central server, no takedowns.`;

    const fallbackHtml = matchedModel
      ? renderModelFallbackHtml(matchedModel)
      : renderCatalogFallbackHtml(
          stats,
          pathname === "/discover"
            ? "Discover Archives — NostrFace"
            : "Uncensorable AI weights, verified by math.",
        );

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
          el.setInnerContent(fallbackHtml, { html: true });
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
