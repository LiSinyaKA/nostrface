# OpenWeights — P2P slice verification record

Date: 2026-12-12 (UTC) · Branch: `feat/p2p-slice` · Base HEAD: `d20cf3d` (phases 1–5) + this
commit (phase 6) · Node v26.14.0 · pnpm 10.33.2 · macOS (darwin-arm64).
Plan: P2P distribution slice, phases 1–6 (hybrid torrents, revisions/datasets, BitTorrent
engine, swarm health, web UI, docs + e2e).

## 1. Full suite

From the repo root: `pnpm -r build && pnpm typecheck && pnpm -r test` → **exit 0**.

| Step | Result |
|---|---|
| `pnpm -r build` | all 5 packages `Done` (core, relay, web, cli, e2e; web bundle `index-*.js 367.76 kB │ gzip 118.58 kB`) |
| `pnpm typecheck` | `apps/web typecheck: Done` (others are covered by `tsc` in build) |
| core tests | `Test Files 9 passed (9) / Tests 84 passed (84)` |
| cli tests | `Test Files 5 passed (5) / Tests 50 passed (50)` (incl. local-tracker 3-client swarm, tamper, fallbacks, HTTP+UDP scrape) |
| e2e | `{"ok": true, …}` — transcript below; **≈0.3 s** in-process, **<1 s** wall incl. pnpm (8/8 repeat runs green, 0.30–0.39 s) |

## 2. E2E: hybrid publish → peer-only download → scrape → health event

`scripts/e2e/src/e2e.ts`, run by `pnpm -r test` (`@openweights/e2e`). Everything is local
and deterministic (fixed fixture bytes ⇒ the same infohashes every run):

1. **Infra:** in-process `@openweights/relay` (`startRelay(0)`) + local `bittorrent-tracker`
   (HTTP + UDP on 127.0.0.1). No public trackers; DHT, LSD, NAT-PMP off.
2. **Publish** via the CLI library (`runPublish` from `@openweights/cli`): 3-file dir
   (unaligned 200 KiB `model.safetensors` ⇒ BEP-47 pad, nested `tokenizer/vocab.txt`),
   16 KiB pieces, `trackers = [local http, local udp]` (no defaults), revision + upstream,
   and a **flat web seed pointing at a closed port** — web seed server is *off*, so if
   peers failed the HTTP fallback would fail too. The `.torrent` is written elsewhere so
   `ow seed` has to rebuild it.
3. **Seed** with `runSeed` (`ow seed <dir> --id …`): rebuilt hybrid metainfo must match the
   event's `x`.
4. **Download** with `runDownload` (`OW_ENGINE=webtorrent`, `--no-p2p` not set): must report
   `p2p.used && p2p.complete`, 3/3 files `verified` with `source: "p2p"`, and each file's
   sha256 is re-checked independently against the event.
5. **Scrape** with `runScrape` (`ow scrape <id> --no-default-trackers --publish --nsec …`):
   tracker answers, 1 kind-2005 event accepted by the relay.
6. **Health event** read back from the relay: `parseSwarmHealthEvent` → `source=tracker-scrape`,
   scraper pubkey, `x` + `i btmh` + model id, counts equal the scrape output, class
   `endangered` (1 seeder < 3); `latestSwarmHealth` picks it when the scraper is trusted and
   ignores it when it isn't.

Live transcript (stderr check log + stdout JSON report; ports are ephemeral):

```console
$ pnpm --filter @openweights/e2e test
> @openweights/e2e@0.1.0 test <repo>/scripts/e2e
> node dist/e2e.js

[e2e +  0.03s] ok  smoke: kind-2003 publish → query → parse round-trip
[e2e +  0.04s] relay ws://127.0.0.1:58682; tracker http://127.0.0.1:58683/announce + udp://127.0.0.1:49225
[e2e +  0.05s] ok  publish: relay accepted kind-2003
[e2e +  0.06s] ok  publish: v1 infohash (x tag)
[e2e +  0.06s] ok  publish: v2 infohash (i btmh:1220… tag) → hybrid
[e2e +  0.06s] ok  publish: only the 2 local trackers (no defaults)
[e2e +  0.06s] ok  publish: one flat web seed
[e2e +  0.06s] ok  publish: 3 files with sha256 tags
[e2e +  0.06s] ok  publish: format + revision tags
[e2e +  0.06s] published 7c05280ed146… x=f93f7b839307eca86383acc2724c1c99a60f7dbe btmh=936140c229d6ea3d…
[e2e +  0.13s] ok  seed: rebuilt metainfo matches event x
[e2e +  0.13s] ok  seed: DHT off
[e2e +  0.28s] ok  download: ok
[e2e +  0.28s] ok  download: engine used, torrent complete
[e2e +  0.28s] ok  download: 3/3 files verified, source=p2p
[e2e +  0.28s] ok  sha256 config.json = d2e840495586f52d…
[e2e +  0.28s] ok  sha256 model.safetensors = 2392c30c49e839aa…
[e2e +  0.28s] ok  sha256 tokenizer/vocab.txt = c6f07fc226ad72cd…
[e2e +  0.28s] ok  download: layout = event file names
[e2e +  0.30s] ok  scrape: ok, 1 model
[e2e +  0.30s] ok  scrape: tracker answered, seeders=1
[e2e +  0.30s] ok  scrape: 1 kind-2005 event accepted
[e2e +  0.30s] ok  health: event found on relay and parsed
[e2e +  0.30s] ok  health: source=tracker-scrape
[e2e +  0.30s] ok  health: signed by scraper, x matches
[e2e +  0.30s] ok  health: btmh + model id
[e2e +  0.30s] ok  health: counts match scrape output
[e2e +  0.30s] ok  health: class=endangered
[e2e +  0.30s] ok  health: latestSwarmHealth (trusted scraper) picks it
[e2e +  0.30s] ok  health: ignored when the scraper is not trusted
{
  "ok": true,
  "smoke": {
    "ok": true,
    "relayAccepted": true,
    "eventsFound": 1,
    "parsedModelEvents": 1,
    "relayStoredEvents": 1
  },
  "p2p": {
    "ok": true,
    "model": "e2e/p2p-hybrid",
    "infoHash": "f93f7b839307eca86383acc2724c1c99a60f7dbe",
    "infoHashV2": "936140c229d6ea3d8b8dabaff604ee529bf0b87ad7862eab5b318797bd2c46e4",
    "trackers": ["http://127.0.0.1:58683/announce", "udp://127.0.0.1:49225"],
    "flatWebSeed": "http://127.0.0.1:58684/ (closed port)",
    "download": {
      "ms": 157,
      "p2p": {
        "used": true,
        "engine": "webtorrent",
        "transports": ["tcp", "utp", "trackers", "webrtc"],
        "complete": true,
        "downloaded": 245760,
        "peers": 1
      },
      "results": [
        {
          "name": "config.json",
          "status": "verified",
          "source": "p2p"
        },
        {
          "name": "model.safetensors",
          "status": "verified",
          "source": "p2p"
        },
        {
          "name": "tokenizer/vocab.txt",
          "status": "verified",
          "source": "p2p"
        }
      ]
    },
    "scrape": {
      "seeders": 1,
      "leechers": 0,
      "completed": 1,
      "health": "endangered"
    },
    "healthEvent": {
      "id": "f9e651c4d5b263139cc4473fb3c811edb3b16600eed9ec752b2e0ef2d67f0066",
      "kind": 2005,
      "pubkey": "505a4b17d54f4d90aa41dc481b960a1c963dd6f5f775d97b10038473ed17b668",
      "tags": [
        ["x", "f93f7b839307eca86383acc2724c1c99a60f7dbe"],
        ["i", "btmh:1220936140c229d6ea3d8b8dabaff604ee529bf0b87ad7862eab5b318797bd2c46e4"],
        ["t", "e2e/p2p-hybrid"],
        ["source", "tracker-scrape"],
        ["seeders", "1"],
        ["leechers", "0"],
        ["completed", "1"],
        ["tracker", "http://127.0.0.1:58683/announce"],
        ["tracker", "udp://127.0.0.1:49225"]
      ]
    }
  },
  "ms": 304
}
[e2e +  0.30s] done in 0.30 s
```

## 3. Screenshots (web UI, phase 5)

Captured with Playwright (headless Chrome) against the dev relay on :7777 seeded with
6 models + 4 datasets and 14 kind-2005 scrape events from a followed ("trusted") reporter,
an unfollowed one, and one publisher self-report; zero console errors/warnings.

| Screenshot | What it shows |
|---|---|
| ![Search with facets](screenshots/06-search-facets.png) `06-search-facets.png` | Search: **Models (7) \| Datasets (4)** tabs; facet sidebar (format safetensors+gguf selected → "clear 2", size buckets <10/10–50/50–250/250+ GB, health, license, architecture, quantization) with per-option counts; sort = Largest; cards with type badge, size/format chips, **health badges** (immortal/vulnerable/endangered, "claimed" vs trusted counts, "no swarm data"), `btih:` + `btmh:`; pager `1–6 of 6 · page 1/1`, per page 25 |
| ![Swarm page](screenshots/07-swarm.png) `07-swarm.png` | Swarm page: 1 relay · 14 scrape reports, **Trusted + claimed / Trusted only** toggle; stat cards (11 items = 7 models · 4 datasets, 1.1 TB, 99 live seeders = 5 trusted · 3 claimed, 32 leechers); survival bar + **3 immortal (≥10) / 3 vulnerable (3–9) / 2 endangered (<3) / 3 unknown**; most-endangered table; `ow download <id> --seed` hint |
| ![Detail with health](screenshots/08-detail-health.png) `08-detail-health.png` | Detail: copyable `ow download qwen/Qwen2.5-72B-Instruct-GGUF --revision 807c1d5… --seed`; **Swarm health** card (42 seeders / 14 leechers / 381 completed, `source: trusted — scrape signed by a followed reporter`, reporter, scrape time, trackers that answered); metadata with type, total size, formats, **revision** (HF tree link) + upstream; **Torrent · hybrid v1+v2 (BEP-52)** card with v1 + v2 infohash, trackers, BEP-19 vs **flat** seeds listed separately; files with published SHA-256 |

## 4. PRD / plan evidence

| Plan item (PRD hook) | Evidence |
|---|---|
| Phase 1 — BEP-52 hybrid torrents, v2 magnets, default trackers (PRD §5.1 v1+v2) | `packages/core/src/hybrid.ts`, `merkle.ts`, `magnet-uri.ts`, `trackers.ts`; libtorrent 2.1.3 golden vectors (7 cases, `packages/core/test/fixtures/hybrid/`) match v1/v2 infohash + info bytes + piece layers; e2e `publish: v2 infohash … → hybrid` (commit `fff1780`) |
| Phase 2 — schema extensions + NIP-35 `title` interop | `nip35.ts` emits `title` + legacy `t`, `i btmh`, `type`, `revision`, `upstream`, `format`, `size`, `tracker`, `file` 4th elem, `webseed … flat`; `test/schema.test.ts`; e2e `publish: format + revision tags`, `one flat web seed` (`8f5f3af`) |
| Phase 2 — HF datasets, revision pinning, flat HF webseeds, `download --revision` (PRD §5.1 HF publish) | `apps/cli/src/hf.ts`, `publish.ts`, `download.ts`; `test/p2p-hf.test.ts` (17: model/dataset/tree fixtures, flat webseed download, revision selection) (`7f333a6`) |
| Phase 3 — webtorrent engine, `--seed`, `ow seed` (PRD §5.3 download) | `apps/cli/src/engine/`, `seed.ts`; `test/p2p-engine.test.ts` (3-client swarm A→B→C with B seeding, tamper, engine-load fallback, metadata-timeout fallback, `OW_ENGINE=none`); **e2e §2 steps 3–4: peer-only download with dead web seed, 3/3 `source: p2p`, sha256 re-verified** (`9b51ee6`) |
| Phase 4 — tracker scrape + signed kind-2005 health, relay `--scrape-interval` (PRD §5.4 seeding status) | `server/relay/src/scrape.ts` (BEP-15/BEP-48), `apps/cli/src/scrape.ts`, `core/src/health.ts`; `test/scrape.test.ts` (6); **e2e §2 steps 5–6: scrape → published + parsed health event, trust filter** (`6655db1`) |
| Phase 5 — web datasets, facets, pagination, health badges, Swarm page (PRD §5.2 discovery) | screenshots 06/07/08 above (`d20cf3d`) |
| Phase 6 — docs + e2e | README (tag table, hybrid/trackers + privacy note, web seeds, datasets/revisions, health trust model, `pnpm -r rebuild`, `OW_ENGINE=none`), DESIGN.md §6 and §8–§11 (schema, interop, thresholds, trust, engine, limitations), this record + `scripts/e2e` |
| Health thresholds endangered <3 / vulnerable 3–9 / immortal ≥10 | `HEALTH_THRESHOLDS`, core tests; e2e `class=endangered` at 1 seeder; Swarm page tiles |
| Trust model: only followed scrapers are "trusted" (plan risk "fake health events") | `latestSwarmHealth({ trustedPubkeys })` — e2e `ignored when the scraper is not trusted`; web `lib/health.ts` (06/07/08: untrusted 99-seeder claims don't override trusted numbers) |
| Public trackers never hit in CI (plan risk) | CLI vitest `OW_ENGINE=none` default; swarm tests + e2e use a local tracker, `dht/lsd/nat: false`, `--no-default-trackers` on scrape; e2e asserts `only the 2 local trackers` + `seed: DHT off` |

Known limitations and accepted risks (ow seed rebuild guessing, v1-only web Publish,
v1-only health matching, `ip` advisory GHSA-2p57-rm9w-gvfp): DESIGN.md §11.
