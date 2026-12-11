# OpenWeights — Design & Tech Stack (DESIGN.md)

> Stack-selection document for goal #7301. It records **what we chose, why, and
> how each choice maps to the PRD** (`docs/OpenWeights-PRD.md`), and how the code
> in this repo keeps the implementation consistent with the selection.

## 1. Chosen stack (summary)

| Layer | Choice | PRD hook |
|---|---|---|
| Language | **TypeScript end-to-end** (Node ≥ 20) | §8 suggests Rust/Go for CLI, Svelte/React for frontend; we pick one language for the whole product (see rationale §3) |
| Nostr | **nostr-tools** (v2) for event signing/verification; NIP-01/07 semantics | §5.1 signed kind-2003, §6 strict signature verification |
| Torrent metadata | **Custom minimal BEP-3 metainfo builder + v1 infohash (SHA-1) + magnet build/parse**, in `packages/core` (zero extra deps) | §5.1 infohash/x-tag, §5.3 magnet generation |
| Web seeds | **BEP-19 `url-list`** carried in metainfo + `ws=` magnet param + `webseed` tags | §5.1/§5.3 web seeds for fast initial downloads |
| Verification | **SHA-256 streaming file verification** (`node:crypto`), tamper detection per file | §5.3 automatic verification, §10 "hash verification catches tampered files" |
| Relay client | **Small `ws`-based relay pool** (connect/publish/query, signature-checks responses) | §4 client-first, §5.2 query relays for kind 2003 |
| Relay server | **`server/relay`**: minimal self-hostable in-memory Nostr relay (NIP-01 EVENT/REQ/OK/EOSE/CLOSE) | §4 "Relays: existing + dedicated", §9 self-hosting |
| Web UI | **Vite + React 18 + TypeScript + Tailwind CSS v4** (`apps/web`) | §4 core client = web app, §8 frontend row |
| CLI | **`apps/cli`** (`ow search|verify|publish`), JSON output for agents | §5.5 CLI + machine-readable output |
| Tests | **vitest** unit tests in `packages/core/test`, plus `scripts/e2e` smoke test (local relay ↔ pool, no internet) | §9 MVP, §10 success criteria |
| Monorepo | **pnpm workspace**: `packages/core`, `apps/web`, `apps/cli`, `server/relay`, `scripts/e2e` | §4 client-first architecture in one repo |

## 2. Repository layout

```
open-weights/
├── DESIGN.md                  ← this file (stack selection, goal #7301)
├── docs/OpenWeights-PRD.md    ← requirements
├── pnpm-workspace.yaml
├── packages/core/             ← @openweights/core: protocol layer
│   ├── src/bencode.ts         BEP-3 bencoder (deterministic, key-sorted)
│   ├── src/metainfo.ts        .torrent metainfo, v1 infohash, magnet build/parse, BEP-19 url-list
│   ├── src/nip35.ts           kind-2003 create/parse (tags: t/d/x/license/architecture/quantization/params/file/sha256/webseed/category)
│   ├── src/verify.ts          SHA-256 streaming verification + tamper detection
│   ├── src/relay.ts           RelayPool: ws publish/query with strict event verification
│   └── test/                  vitest unit tests (bencode/metainfo/nip35/verify/relay)
├── apps/web/                  ← Vite + React + TS + Tailwind v4 client (Discover UI)
├── apps/cli/                  ← `ow` CLI (search/verify/publish), JSON output
├── server/relay/              ← @openweights/relay: self-hostable minimal relay + startRelay()
└── scripts/e2e/                ← end-to-end smoke: relay + publish + query + parse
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

2. **Custom minimal BEP-3/BEP-19 code instead of a torrent library.**
   For publishing we only need *metainfo serialization + infohash + magnet
   URI* — not a full BitTorrent client. Hand-rolling ~150 lines of bencode keeps
   the dependency surface tiny and auditable, and lets the infohash be computed
   deterministically in tests. Real piece-hashing/seeding is delegated to existing
   clients (PRD §3 non-goal: "not replacing BitTorrent"); the magnet we emit works
   with any of them, including *arr stacks via web seeds.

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
  `createModelEvent()` signs a kind-2003 event with `t` (title), `d` (modelId
  `org/model`), `x` (infohash), `license`, `architecture`, `quantization`,
  `params`, repeatable `file` (name+size) and `sha256` (per-file official hash)
  tags, repeatable `webseed` (BEP-19 URLs) and `category` tags.
  `parseModelEvent()` is the strict inverse (verifies signature, returns null on
  any tampering).
- **§5.1 v1/v2 infohashes** → `metainfo.ts` implements v1 (SHA-1 of bencoded
  info dict) now; v2 (BEP-52) is a documented extension point (`urn:btmh`).
- **§5.2 Discovery** → `relay.ts` `RelayPool.query()` (kinds/tag filters), CLI
  `ow search` filters locally; WoT filtering builds on NIP-02 follows later.
- **§5.3 Download & verification** → `metainfo.ts` `buildTorrent()` emits
  metainfo + magnet (with `ws=` web seeds); `verify.ts` streams SHA-256 and
  reports `verified|tampered|missing|no-hash-published` per file.
- **§5.5 CLI/agents** → `apps/cli` prints JSON (`{ok, results:[...]}`) so an
  agent can consume `search`/`verify` without parsing prose.
- **§6 Security/privacy** → strict `verifyEvent` on every ingest path (pool
  client, relay server, parser); no telemetry anywhere; keys never leave the
  client (CLI accepts a key file, web client will use NIP-07).
- **§10 Success criteria** → `scripts/e2e` demonstrates publish→relay→discover→
  parse locally; unit tests demonstrate tamper detection.

## 5. Commands

```bash
pnpm install                 # install workspace
pnpm -r build                 # build every package (tsc / vite)
pnpm --filter @openweights/core test   # vitest unit tests
pnpm --filter @openweights/e2e test    # local e2e smoke (no internet)
pnpm --filter @openweights/web dev     # Vite dev server (UI)
node server/relay/dist/index.js --port=7284   # run the local relay
```
## 6. Infohash versioning decision (v1-only, BEP-52 optional)

The PRD §5.1 asks for "both v1 and v2 (BEP-52) infohashes where relevant".
**Decision: v1 infohash (SHA-1) is the only required form; v2 is an optional
extension point.**

- Rationale: v1 is universally supported by every torrent client and every
  *arr stack, while v2 (`urn:btmh`, multi/mixed-mode hashes) adds a
  hash-verification benefit that only matters for v2-aware peers. The MVP
  goal is maximal interoperability with existing BitTorrent tooling.
- Consequence: `metainfo.ts` emits `info` dicts with SHA-1 `pieces` only,
  and magnets are `magnet:?xt=urn:btih:<40-hex>` — standard v1.
- **Magnets pass through unchanged**: if a publisher supplies a v2 or
  hybrid magnet/infohash elsewhere, OpenWeights carries it verbatim in the
  kind-2003 event (the `x` tag accepts 40–64 hex chars) and hands it to the
  torrent client untouched; no v2 metainfo construction is implemented.
- When v2 support lands, it will be additive (`urn:btmh` magnets + optional
  v2 `pieces`), never a break of v1 events.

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
