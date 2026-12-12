# OpenWeights — Design & Tech Stack (DESIGN.md)

> Stack-selection document for goal #7301. It records **what we chose, why, and
> how each choice maps to the PRD** (`docs/OpenWeights-PRD.md`), and how the code
> in this repo keeps the implementation consistent with the selection.

## 1. Chosen stack (summary)

| Layer | Choice | PRD hook |
|---|---|---|
| Language | **TypeScript end-to-end** (Node ≥ 20) | §8 suggests Rust/Go for CLI, Svelte/React for frontend; we pick one language for the whole product (see rationale §3) |
| Nostr | **nostr-tools** (v2) for event signing/verification; NIP-01/07 semantics | §5.1 signed kind-2003, §6 strict signature verification |
| Torrent metadata | **Custom BEP-3 bencode + BEP-52 hybrid (v1+v2) metainfo builder** (streamed SHA-1 pieces + SHA-256 merkle, BEP-47 pads) + dual-`xt` magnets, in `packages/core` (zero extra deps; libtorrent golden vectors) | §5.1 infohash/x-tag + v2, §5.3 magnet generation |
| BitTorrent engine | **`webtorrent@3`** behind a `TorrentEngine` interface in `apps/cli/src/engine/` (TCP/uTP/WebRTC/trackers/DHT), custom storage, lazy-loaded with web-seed fallback | §5.3 download, seeding |
| Web seeds | **BEP-19 `url-list`** + `ws=` magnet param + `webseed` tags, plus **flat** seeds (`["webseed",url,"flat"]`, e.g. pinned HF `resolve/<rev>/`) | §5.1/§5.3 web seeds for fast initial downloads |
| Verification | **SHA-256 streaming file verification** (`node:crypto`), tamper detection per file | §5.3 automatic verification, §10 "hash verification catches tampered files" |
| Relay client | **Small `ws`-based relay pool** (connect/publish/query, signature-checks responses) | §4 client-first, §5.2 query relays for kind 2003 |
| Relay server | **`server/relay`**: minimal self-hostable in-memory Nostr relay (NIP-01 EVENT/REQ/OK/EOSE/CLOSE) | §4 "Relays: existing + dedicated", §9 self-hosting |
| Web UI | **Vite + React 18 + TypeScript + Tailwind CSS v4** (`apps/web`) | §4 core client = web app, §8 frontend row |
| CLI | **`apps/cli`** (`ow search|verify|publish`), JSON output for agents | §5.5 CLI + machine-readable output |
| Tests | **vitest** unit tests in `packages/core/test` + `apps/cli/test` (local-tracker swarms), plus `scripts/e2e` (local relay + local tracker: publish → peer-only download → scrape → health event; no internet) | §9 MVP, §10 success criteria |
| Monorepo | **pnpm workspace**: `packages/core`, `apps/web`, `apps/cli`, `server/relay`, `scripts/e2e` | §4 client-first architecture in one repo |

## 2. Repository layout

```
open-weights/
├── DESIGN.md                  ← this file (stack selection, goal #7301)
├── docs/OpenWeights-PRD.md    ← requirements
├── pnpm-workspace.yaml
├── packages/core/             ← @openweights/core: protocol layer
│   ├── src/bencode.ts         BEP-3 bencoder (deterministic, key-sorted)
│   ├── src/metainfo.ts        .torrent metainfo (legacy v1 builder), node entry re-exports
│   ├── src/hybrid.ts          BEP-52 hybrid builder (streamed v1 pieces + v2 merkle + sha256, BEP-47 pads)
│   ├── src/merkle.ts          BEP-52 SHA-256 merkle (16 KiB blocks, pieces root, piece layers)
│   ├── src/magnet-uri.ts      magnet build/parse (btih + btmh, tr=, ws=)
│   ├── src/trackers.ts        DEFAULT_TRACKERS + resolveTrackers
│   ├── src/health.ts          classifyHealth + kind-2005 tracker-scrape events, latestSwarmHealth
│   ├── src/nip35.ts           kind-2003 create/parse (see §8), detectFormats
│   ├── src/verify.ts          SHA-256 streaming verification + tamper detection
│   ├── src/relay.ts           RelayPool: ws publish/query with strict event verification
│   └── test/                  vitest unit tests (bencode/metainfo/nip35/verify/relay)
├── apps/web/                  ← Vite + React + TS + Tailwind v4 client (Discover UI)
├── apps/cli/                  ← `ow` CLI (publish/search/download/seed/scrape/…), JSON output; src/engine/ = webtorrent engine
├── server/relay/              ← @openweights/relay: self-hostable minimal relay + startRelay() + dependency-free tracker scraper (./scrape)
└── scripts/e2e/                ← end-to-end: smoke + P2P (hybrid publish → peer download → scrape → health)
```

## 3. Rationale for the (PRD-diverging) choices

1. **TypeScript end-to-end instead of Rust/Go CLI + Svelte/React split.**
   The PRD's core value is *one client-first product* that a human or an agent can
   run anywhere. A single language lets the browser app, CLI, relay server and
   protocol layer share `@openweights/core` verbatim (same event encoding, same
   verification code paths — important for §6 "strict signature verification":
   there is exactly one implementation to audit). nostr-tools v2 is mature,
   audited enough for MVP, and removes the need to hand-roll secp256k1 signing.
   Rust/Go can be introduced later for the optional local indexer (§4) without
   touching the client contract, which is pure JSON over ws.

2. **Custom BEP-3/BEP-19/BEP-52 metainfo code; a torrent library only for
   the transport.** Publishing needs *metainfo serialization + infohashes +
   magnet URI*, and must be byte-exact and deterministic (the infohash is the
   identity in the event). That stays hand-rolled in `packages/core` and is
   pinned to libtorrent's output by golden vectors. Moving bytes between
   peers is delegated to `webtorrent` (§10) — we still don't replace
   BitTorrent (PRD §3 non-goal); the magnets we emit work with any client,
   including *arr stacks via web seeds.

3. **`ws` relay pool rather than nostr-tools `SimplePool`.**
   The PRD wants the client to work against *user-chosen relays* with privacy
   defaults. A small explicit pool (~180 lines) makes the connection/timeout/OK
   semantics visible and testable offline (the unit tests spin up a local relay
   on 127.0.0.1), and avoids pulling in nostr-tools' relay-side extras.

4. **Vite + React + Tailwind v4 for the web client.**
   Matches the Stitch design direction (dark-first, technical aesthetic), builds
   to a static bundle suitable for the "optional web gateway" (§4: can be taken
   down without killing the network), and NIP-07 login can be layered on later
   without changing the stack.

5. **In-memory minimal relay for e2e/dev.**
   §9 wants "at least one public relay reliably serves the events"; we ship a
   zero-config self-hostable relay (`ow-relay`) so the whole flow is verifiable
   with no internet at all — supporting §6 censorship-resistance/offline-first.

## 4. How the code maps to PRD sections

- **§5.1 Publishing (kind 2003)** → `packages/core/src/nip35.ts`:
  `createModelEvent()` signs a kind-2003 event with the tags in §8.
  `parseModelEvent()` is the strict inverse (verifies signature, returns null on
  any tampering).
- **§5.1 v1/v2 infohashes** → `metainfo.ts` `createHybridTorrent()` (Node
  entry) emits BEP-52 hybrid torrents; see §6.
- **§5.2 Discovery** → `relay.ts` `RelayPool.query()` (kinds/tag filters), CLI
  `ow search` filters locally; WoT filtering builds on NIP-02 follows later.
- **§5.3 Download & verification** → `ow download` (§10): webtorrent peers,
  then BEP-19/flat web seeds; `verify.ts` streams SHA-256 and reports
  `verified|tampered|missing|no-hash-published` per file; `--seed` / `ow seed`.
- **§5.5 CLI/agents** → `apps/cli` prints JSON (`{ok, results:[...]}`) so an
  agent can consume `search`/`verify` without parsing prose.
- **§6 Security/privacy** → strict `verifyEvent` on every ingest path (pool
  client, relay server, parser); no telemetry anywhere; keys never leave the
  client (CLI accepts a key file, web client will use NIP-07).
- **§10 Success criteria** → `scripts/e2e` demonstrates publish→relay→discover→
  parse locally, then hybrid publish → peer-only download → tracker scrape →
  signed health event (`docs/verification/p2p-verification.md`); unit tests
  demonstrate tamper detection.

## 5. Commands

```bash
pnpm install                 # install workspace
pnpm -r rebuild               # once per checkout: native addons (node-datachannel, utp-native)
pnpm -r build                 # build every package (tsc / vite)
pnpm --filter @openweights/core test   # vitest unit tests
pnpm --filter @openweights/e2e test    # local e2e smoke (no internet)
pnpm --filter @openweights/web dev     # Vite dev server (UI)
node server/relay/dist/index.js --port=7284   # run the local relay
```
## 6. Infohash versioning decision (BEP-52 hybrid by default)

The PRD §5.1 asks for "both v1 and v2 (BEP-52) infohashes where relevant".
**Decision (P2P slice): `ow publish` always builds a BEP-52 *hybrid*
torrent** — one info dict that is simultaneously a valid v1 torrent
(`pieces`, BEP-47 pad files) and a valid v2 torrent (`file tree`,
`piece layers`, `meta version: 2`).

- The event carries both: `["x", v1hex]` (NIP-35) and
  `["i", "btmh:1220<v2hex>"]`; magnets carry `xt=urn:btih:` *and*
  `xt=urn:btmh:1220…`. v1-only clients and *arr stacks keep working; v2
  clients (libtorrent 2, qBittorrent) get per-file merkle identity
  (`file` tag 4th element = pieces root).
- Correctness is pinned by golden vectors generated with python-libtorrent
  2.1 (`packages/core/test/fixtures/hybrid/`, 7 cases): v1/v2 infohashes,
  info-dict bytes and `piece layers` bytes match exactly.
- The webtorrent engine downloads through the v1 view (it has no BEP-52
  download support); pad files never reach disk (§10).
- Older v1-only events still parse; `x` remains required.
- The legacy placeholder v1 builder (`buildTorrent`) is kept for the browser
  Publish page (see §11).

## 7. Torznab / indexer choice (PRD §4 local indexer, §5.5)

The PRD suggests a Go/Rust local indexer for *arr integration. **Decision:
implement the Torznab endpoint in TypeScript inside the CLI (`ow torznab`)**
rather than as a separate Go/Rust service.

- Rationale: Torznab is a thin HTTP+XML protocol over relay queries. The
  CLI already owns the relay pool, event parsing, and magnet generation, so
  `ow torznab --port 9117 --relay ws://...` reuses 100% of the existing
  code path and adds zero new dependencies. A future Go/Rust indexer can be
  dropped in later without changing the client contract.
- Endpoint: `GET /api?t=caps|search|tvsearch&q=...` serving RSS with
  Newznab category 2000 ("AI Models"), items carrying `link`/`guid`/
  `comments` = magnet, `size` = sum of file sizes, `pubDate` = event
  `created_at`, and attrs for `infohash`, `modelId`, `license`, `sha256`.
- Agent mode: `--json` makes `/api` return JSON instead of XML so AI agents
  get the same machine-readable data without an XML parser.
- Caching: a short in-process TTL cache (default 3s) keeps responses under
  the PRD §6 "<2s on a local indexer" target.


## 8. Event schema (kind 2003) and NIP-35 interop

All P2P-slice changes are **additive**: older events still parse, and every
new field has a default. `ParsedModelEvent` gained `infoHashV2`, `trackers`,
`type`, `revision`, `upstream`, `formats`, `totalSize`, `webSeedEntries`.

| Tag | New/changed | Purpose |
|---|---|---|
| `["title", t]` | **new** | NIP-35 title (parser prefers it) |
| `["t", t]` | unchanged (legacy) | title, still emitted this release — see interop note |
| `["d", "org/name"]` | unchanged | model / dataset id (required) |
| `["x", v1hex]` | unchanged | v1 infohash (NIP-35, required) |
| `["i", "btmh:1220<v2hex>"]` | **new** | v2 infohash (multihash, like magnet `urn:btmh`) |
| `["tracker", url]` | **new**, repeatable | NIP-35 tracker tag |
| `["type", "model" \| "dataset"]` | **new** (always emitted) | missing ⇒ `model` |
| `["revision", commitSha]` | **new** | upstream pin (HF commit) |
| `["upstream", url]` | **new** | e.g. `https://huggingface.co/<id>` |
| `["format", fmt]` | **new**, repeatable | `detectFormats()` from extensions → facets |
| `["size", totalBytes]` | **new** | size-bucket filter without summing files (fallback: sum of `file` sizes) |
| `["file", name, size, piecesRootHex?]` | 4th element optional | v2 per-file pieces root |
| `["sha256", name, hex]` | unchanged | per-file SHA-256, the download trust boundary |
| `["webseed", url, "flat"?]` | 3rd element optional | `"flat"` ⇒ file URL = `url + path` (HF `resolve/<rev>/`); plain = BEP-19 |
| `license`/`architecture`/`quantization`/`params`/`category` | unchanged | metadata |
| `["seeders", n]`/`["leechers", n]` | unchanged | publisher self-report ("claimed") |

**Flat vs BEP-19 web seeds.** BEP-19 multi-file semantics append
`<torrent-name>/<path>` to the seed URL, which does not match Hugging Face's
`resolve/<rev>/<path>` layout. Flat seeds are therefore event-only (kept out
of the torrent `url-list` and magnet `ws=`); our downloader joins
`base + path`. Since the event has no torrent-name tag, a plain
`["webseed", url]` is also joined `base + path` by `ow download` (the
pre-slice OpenWeights behaviour); `base/<name>/path` is only tried when a
torrent name is known.

> **NIP-35 title interop.** NIP-35 uses `["title", …]` for the title and
> `["t", …]` for hashtags; pre-slice OpenWeights put the title in `t`, which
> breaks interop with other NIP-35 clients (dtan.xyz etc.).
> **This release emits both `title` and the legacy `t`-as-title**; the parser
> prefers `title` and falls back to `t`, so old and new events both work.
> **Next release `t` becomes hashtags/categories** (NIP-35 semantics) and
> the title lives only in `title`. Clients that still read `t` as the title
> must switch to `title` before then. (Foreign NIP-35 events without a `d`
> tag still don't parse — intentional, to keep non-model torrents out.)

## 9. Swarm health: thresholds and trust model

- **Classes** (`classifyHealth`, `HEALTH_THRESHOLDS`), chosen to match
  OpenFace for familiarity: **endangered** < 3 seeders, **vulnerable** 3–9,
  **immortal** ≥ 10.
- **Measurement.** Browsers can't scrape UDP trackers, so scraping happens
  server-side: `ow scrape <id>|--all` (BEP-15 UDP + BEP-48 HTTP, max across
  trackers; a tracker that fails is skipped, all-down ⇒ `known: false` and
  nothing is published) or the relay's in-process bot
  (`--scrape-interval=15m --scrape-nsec=…`). Both use the dependency-free
  scraper in `server/relay/src/scrape.ts`.
- **Transport.** Results are signed **kind-2005** events with
  `["source","tracker-scrape"]` + `x` (+ `i` btmh, `t` model id), `seeders`,
  `leechers`, `completed`, and the `tracker`s that answered. Same kind as
  "I'm seeding" status; the `source` tag tells them apart.
- **Trust.** A scrape event is just a signed claim; anyone can publish
  "999 seeders". The web client therefore shows health as **trusted only
  when the newest scrape event comes from a followed pubkey** (the existing
  `classifyTrust` → "verified"); newest wins per infohash
  (`latestSwarmHealth(events, { trustedPubkeys })`). Scrapes from
  unfollowed keys and the publisher's own `seeders`/`leechers` tags are shown
  as **"claimed"**, and an untrusted claim never overrides a trusted number.
  The Swarm page can toggle "Trusted + claimed" / "Trusted only".
- **Operational consequence.** With an empty follow list everything is
  "claimed". Scraper operators should publish their scraper **npub** (relay
  README, website, pinned note) and use a dedicated key; users add that npub
  in **Settings → Web-of-Trust follow list**.

## 10. BitTorrent engine architecture (CLI)

```
ow download <id>
  1. resolve event   (relays; --revision / --author / newest)
  2. engine.fetch    webtorrent, PEERS ONLY: magnet (btih + event trackers),
                     DHT unless --no-dht, TCP/uTP/WebRTC; custom chunk store
                     writes <dir>/<event path> directly (no torrent-name dir,
                     BEP-47 pads virtual, never on disk). Gives up on
                     metadata timeout (--peer-timeout: 15s with web seeds,
                     120s without) or stall (--stall-timeout 60s).
  3. HTTP fallback   for every file still missing or not matching: flat seeds
                     (base + path) and BEP-19 seeds, .part + Range resume
  4. sha256 verify   EVERY file against the event's sha256 tags — the trust
                     boundary; tampered/missing ⇒ non-zero exit
  5. --seed          only after 4 passed; until Ctrl-C / --seed-ratio / --seed-time
```

- **Engine ≠ trust boundary.** v1 SHA-1 piece checks only prove the bytes
  match the torrent the publisher made. The event's `sha256` tags are what
  users trust, exactly as for web seeds; nothing unverified is ever seeded.
- **Why web seeds are not inside webtorrent.** Its BEP-19 client would
  request the hybrid torrent's pad files over HTTP (404s), and flat HF seeds
  aren't BEP-19 at all. So peers and HTTP run sequentially; a model with web
  seeds but no peers starts ~15 s later (`--peer-timeout` / `--no-p2p`).
- **Loading.** The engine and its native addons (`node-datachannel`,
  `utp-native`) are imported lazily: if they fail to load, `ow download`
  warns and uses web seeds. `OW_ENGINE=none` disables it. LSD and
  UPnP/NAT-PMP are off by default for privacy.
- **`ow seed <dir> --id`** serves already-downloaded files: it uses a
  matching `.torrent` (`--torrent`, or the one `ow publish` wrote) or
  rebuilds the hybrid info dict, and only announces if the rebuilt `x`
  equals the event's (and the files match the event's sha256).
- **Tests** never touch public trackers/DHT: CLI vitest sets
  `OW_ENGINE=none` globally; swarm tests and `scripts/e2e` opt in with a
  local `bittorrent-tracker` and `dht/lsd/nat: false`.

## 11. Known limitations (P2P slice)

1. **`ow seed` has to guess the rebuild.** The event records neither the
   torrent name nor the piece length, so without a `.torrent` it tries the
   piece length `ow publish` would pick (or `--piece-length`) with a few
   name candidates (folder name, model-id tail, title, variants). A custom
   `--piece-length` at publish time needs the same flag on `ow seed`.
   Adding `name`/`piece-length` tags would remove the guessing.
2. **Web Publish is still v1-only.** `createHybridTorrent` is in core's Node
   entry only; the browser Publish page uses the legacy v1 builder (it does
   emit type/formats/size/trackers/revision). Exposing hybrid hashing to the
   browser is an additive follow-up.
3. **Health matching is v1-only.** Scrapes and the web client key health by
   the v1 infohash (`x`); a v2-only event would never get health data.
   Trackers are also scraped by v1 infohash.
4. **webtorrent re-encodes the info dict** for `ut_metadata`; for exotic
   file names (chars above U+FFFF, invalid UTF-8) the bytes could differ and
   peers would reject the metadata. ASCII and normal Unicode are fine.
5. **Engine downloads write in place** (no `.part`); a half-finished peer
   download leaves partial files that the next run re-checks piece by piece.
6. **Web health query** fetches up to 5000 kind-2005 events and filters
   client-side; large relays should get per-infohash `#x` queries.
7. **Accepted risk: `ip` advisory GHSA-2p57-rm9w-gvfp** (SSRF
   mis-categorisation in `isPublic`, `ip <= 2.0.1`) arrives via
   `webtorrent → torrent-discovery → bittorrent-tracker → ip@2.0.1`. There
   is no patched `ip` release upstream. Inside `bittorrent-tracker`, `ip` is
   only imported by the *tracker server's* UDP parser
   (`lib/server/parse-udp.js`), which OpenWeights runs only in tests (local
   tracker); the CLI uses the tracker *client*, OpenWeights code never calls
   `ip` (let alone `isPublic`) itself, the relay doesn't depend on
   `bittorrent-tracker` at all (own scraper), and the engine can be disabled
   with `OW_ENGINE=none`. Revisit when upstream ships a fix.
