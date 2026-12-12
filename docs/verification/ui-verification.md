# OpenWeights — UI & End-to-End Verification Record

Date: 2026-12-12 (UTC) · Branch: `multy/task-22/open-weights` · Verified HEAD: `99199d0`
Method: fresh shell, proxy vars unset (`NO_PROXY=127.0.0.1,localhost`), hard timers, real
live relay + web seed + browser (Playwright/Chromium headless, system Chrome channel).

## 1. Full suite re-run (integration check after the two parallel merges)

| Step | Command | Result |
|---|---|---|
| Install | `pnpm install --frozen-lockfile` | `Already up to date — Done in 407ms` (exit 0) |
| Build | `pnpm -r build` | all 5 projects `Done` (exit 0); web bundle `dist/assets/index-*.js 318.65 kB | gzip: 103.53 kB` |
| Core tests | `pnpm --filter @openweights/core test` | `Test Files 7 passed (7) / Tests 51 passed (51)` (exit 0) |
| CLI tests | `pnpm --filter @openweights/cli test` | `Test Files 2 passed (2) / Tests 19 passed (19)` (exit 0) |
| E2E tests | `pnpm --filter @openweights/e2e test` | `{"ok": true, "relayAccepted": true, "eventsFound": 1, "parsedModelEvents": 1, "relayStoredEvents": 1}` (exit 0) |

No integration break found between the two parallel merges (core exports, CLI usage of
core, web usage of core all compile and pass). One small enhancement added during
verification: `--seeders/--leechers` swarm tags on kind-2003 (commit `8c325ab`), so the
Discover feed can show reported swarm stats.

## 2. Live data seeding (real relay + real web seed)

Servers started (background):
- relay: `node server/relay/dist/index.js --port=7777 --data=/tmp/ow-verify/relay.json`
  → `ow-relay listening on ws://0.0.0.0:7777 (persisting to /tmp/ow-verify/relay.json)`
- web seed: `node scripts/ow-static-server.mjs /tmp/ow-fixture 8099` (Range-capable)
  → `ow-static listening on http://127.0.0.1:8099 root=/tmp/ow-fixture`

Published 2 model events (different nsecs) + 1 comment + 1 seeding-status + 1 report:

```
ow publish /tmp/ow-fixture/demo-llama-8b --id demo-llama/demo-llama-8b --title 'Demo Llama 8B'
  --license apache-2.0 --arch llama --quant Q4_K_M --params 8B
  --webseed http://127.0.0.1:8099/ --seeders 12 --leechers 3
  → ok:true, infoHash e2e8edb12fa9088776367a83b79aeb036e4491bd, publish.accepted=true
ow publish /tmp/ow-fixture/demo-qwen-72b --id demo-qwen/demo-qwen-72b --title 'Demo Qwen 72B'
  --license mit --arch qwen2 --quant Q4_K_M --params 72B --seeders 5 --leechers 1
  → ok:true, infoHash 77929b90f401bacd986654d2f9146bf97f4269cf, publish.accepted=true
ow comment demo-llama/demo-llama-8b --content 'Works great on my M2 Mac …' → accepted=true
ow seed-status demo-llama/demo-llama-8b --seeding                          → accepted=true
ow report  demo-qwen/demo-qwen-72b --type mislabeled                       → accepted=true
```

Relay persistence check: `/tmp/ow-verify/relay.json` holds **5 stored events, kinds [1984, 2003, 2004, 2005]**.
Live search check: `ow search demo --relay ws://127.0.0.1:7777` returned both models.

## 3. Web UI screenshots (http://127.0.0.1:4173/, vite preview of the production build)

Captured with Playwright (headless Chrome, 1440px viewport) against the live relay.
Each PNG was inspected after capture via (a) pixel analysis of the rendered bitmap and
(b) OCR of visible text — all 5 render the real UI, not blank/error pages.

| File | Size | Visually confirmed |
|---|---|---|
| `screenshots/01-discover.png` | 59.6 KB | Dark #0A0E14 bg 78% of pixels, cyan accents; nav + "Discover" header; both published models ("Demo Qwen 72B", "Demo Llama 8B") with license/quant/params/arch badges, mono `btih:` infohash text, swarm stats "▲ 12 seed / ▼ 3 leech" and "▲ 5 seed / ▼ 1 leech", Download / magnet / Details actions |
| `screenshots/02-search.png` | 63.2 KB | Query `demo` entered in the search box, License/Architecture/Quantization filter panels, "2 results for 'demo'", both model cards with swarm stats |
| `screenshots/03-model-detail.png` | 162.6 KB | Title "Demo Llama 8B", metadata table (license/architecture/quantization/params/webseeds), Nostr event panel (event id, publisher, signature, created), FILES (2) table with SHA-256 badges + "published" status, SEEDING STATUS (1) "seeding", COMMENTS (1) showing the published comment, report + mute actions, magnet copy / open-in-client buttons |
| `screenshots/04-publish.png` | 98.3 KB | Publish wizard: step 1 Source files, step 2 Metadata (title/model id/license/architecture/quantization/params/webseed/description), step 3 Metainfo & magnet, NIP-07 fallback notice |
| `screenshots/05-settings.png` | 115.8 KB | Relay pool with `ws://127.0.0.1:7777` + add/reset controls, Nostr keys section (import/export/rotate, key management), Web-of-Trust follow list, mute list, offline cache ("4 cached entries · 12.6 KB", clear/refresh), privacy "no telemetry" notice |

Design-token check (from pixel analysis + OCR): dark background `#0A0E14` dominates all
five screens, cyan (`#22D3EE`) accents present on Discover/Search/Detail/Publish, mono
font for infohash/event-id text — consistent with `docs/design/design-spec.md`.

## 4. Browser console (must be error-free)

`console.log` (this file's companion): 1 line, **0 errors** —
```
[verbose] [DOM] Password field is not contained in a form: (More info: https://goo.gle/9p2vKq)
```
The only error before the fix was the implicit `/favicon.ico` 404; resolved by the inline
data-URI favicon (commit `99199d0`). The remaining line is a verbose browser DOM hint, not an error.

## 5. PRD requirement → evidence

| PRD requirement | Evidence |
|---|---|
| §5.1 Publishing (kind 2003, SHA-256, magnet, web seeds) | `docs/verification/e2e-run.log` (publish JSON + torrent) + live publish above + `screenshots/04-publish.png` |
| §5.2 Discovery & search (filters, Wo-T, swarm stats) | `screenshots/01-discover.png`, `screenshots/02-search.png` (swarm ▲/▼ stats, filter panels) |
| §5.3 Download & verification (web seed, tamper detection) | `docs/verification/e2e-run.log` (download/verify exit 0; one-byte tamper → `tampered:1` exit 1; missing file → exit 1) |
| §5.4 Social & coordination (comments, seeding status, reports, mute) | `screenshots/03-model-detail.png` (comments thread, seeding status, report + mute), live `ow comment/seed-status/report` accepted |
| §5.5 Agent & developer interfaces (CLI, Torznab, HF import) | `docs/verification/e2e-run.log` (CLI JSON flows) + commit `6e173b1` (`ow torznab` caps/search/tvsearch, `ow hf-import`) |
| §6 Non-functional (strict signature verification, no telemetry) | `screenshots/05-settings.png` (privacy notice), `screenshots/03-model-detail.png` (signature/trust row); core tests 51/51 incl. invalid-signature rejection |
| §7 User stories (publish→discover→download; agent CLI; self-hosted indexer) | `docs/verification/e2e-run.log` end-to-end transcript; relay `--data` persistence self-hosting demo above |
| §10 Success criteria (publish/discover/download w/o websites; tamper caught; relay persists) | live run above: relay stored 5 events across kinds; e2e tamper detection; `scripts/e2e` `ok:true` |
| Tech stack choice & consistency | `DESIGN.md`, `README.md` |
| Stitch UI design consistency | `docs/design/design-spec.md` vs tokens visible in screenshots |

## 6. Reproduce

```bash
pnpm install --frozen-lockfile && pnpm -r build
pnpm --filter @openweights/core test && pnpm --filter @openweights/cli test && pnpm --filter @openweights/e2e test
node server/relay/dist/index.js --port=7777 --data=/tmp/ow-verify/relay.json &
node scripts/ow-static-server.mjs /tmp/ow-fixture 8099 &
node apps/cli/dist/cli.js publish /tmp/ow-fixture/demo-llama-8b --id demo-llama/demo-llama-8b \
  --title 'Demo Llama 8B' --license apache-2.0 --arch llama --quant Q4_K_M --params 8B \
  --nsec <64-hex> --relays ws://127.0.0.1:7777 --webseed http://127.0.0.1:8099/ --seeders 12 --leechers 3
pnpm --filter @openweights/web preview --port 4173   # open http://127.0.0.1:4173/
python3 capture-ui.py                                # re-captures screenshots/ + console.log
```