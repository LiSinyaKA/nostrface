/**
 * WebSeed URL synthesis & filtering for NostrFace.
 *
 * Every archive with a pinned Hugging Face revision gets a native stateless
 * BEP-19 WebSeed at `https://nostrface.co/ws/<model|dataset>/<org>/<repo>/<rev>/`
 * (which serves virtual zero bytes for BEP-47 `.pad/*` files and 302-redirects
 * real files — preserving nested subdirectories — directly to Hugging Face CDN).
 */
import type { ParsedModelEvent, WebSeed } from "@nostrface/core";

const SAFE_SEG = /^[A-Za-z0-9._-]+$/;
const OPENFACE_WS_RE = /^https?:\/\/(?:www\.)?openface\.co\/ws\//i;

/** Derive `https://nostrface.co/ws/<type>/<org>/<repo>/<rev>/` when the event is HF-pinned. */
export function nostrFaceWebSeedFor(m: ParsedModelEvent): string | null {
  const rev = m.revision?.trim();
  if (!rev || !SAFE_SEG.test(rev)) return null;
  const parts = m.modelId.split("/");
  if (parts.length !== 2 || !SAFE_SEG.test(parts[0]) || !SAFE_SEG.test(parts[1])) return null;

  const isHfBacked =
    Boolean(m.upstream && /huggingface\.co\//i.test(m.upstream)) ||
    (m.webSeedEntries ?? []).some(
      (w) => /huggingface\.co\//i.test(w.url) || OPENFACE_WS_RE.test(w.url),
    );
  if (!isHfBacked) return null;

  const kind = m.type === "dataset" ? "dataset" : "model";
  return `https://nostrface.co/ws/${kind}/${parts[0]}/${parts[1]}/${rev}/`;
}

/**
 * Deduplicated WebSeeds to display on ModelDetail.
 * Prefers our native `nostrface.co/ws/...` BEP-19 WebSeed over imported
 * `openface.co/ws/...` proxies, while keeping all custom BEP-19 & flat HF seeds.
 */
export function displayWebSeedsFor(m: ParsedModelEvent): WebSeed[] {
  const out: WebSeed[] = [];
  const seen = new Set<string>();
  const add = (url: string, flat: boolean) => {
    const key = url.trim();
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ url: key, flat });
  };

  const nativeWs = nostrFaceWebSeedFor(m);
  if (nativeWs) add(nativeWs, false);

  for (const w of m.webSeedEntries ?? []) {
    // Replace third-party openface.co/ws/ proxy when our native nostrface.co/ws/ covers the exact same repo@rev
    if (nativeWs && !w.flat && OPENFACE_WS_RE.test(w.url)) continue;
    add(w.url, w.flat);
  }
  return out;
}

/** BEP-19 WebSeed URLs suitable for BitTorrent magnet `ws=` parameters. */
export function bep19WebSeedsFor(m: ParsedModelEvent): string[] {
  return displayWebSeedsFor(m)
    .filter((w) => !w.flat)
    .map((w) => w.url);
}
