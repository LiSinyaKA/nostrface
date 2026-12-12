# OpenWeights

A **Nostr-native, censorship-resistant discovery and coordination layer for
open-weight AI models**. Publish and discover verified BitTorrent magnets via
signed NIP-35 (kind 2003)) events; actual file transfer stays BitTorrent
(DHT + optional BEP-19 web seeds). No central indexer, no website, no
telemetry — the network is the relay set you choose.

Requirements: `docs/OpenWeights-PRD.md`. Stack decisions: `DESIGN.md`.

## Architecture

```
                ┌──────────────────────────────────────────────────┐
                │                    Nostr relays                   │
                │  (ws:// — user-chosen; public or self-hosted)     │
                │   kind 2003 models · 2004 comments · 2005 seeds   │
                │   1984 reports · strict signature verification    │
                └───────▲──────────────────────────────▲────────────┘
                        │ NIP-01 EVENT/REQ            │
        ┌───────────────┴──────────┐      ┌───────────┴───────────────┐
        │  ow CLI (apps/cli)       │      │  Web client (apps/web)    │
        │  publish/search/info/    │      │  Discover/Search/Detail/  │
        │  download/verify/torznab/ │     │  Publish/Settings · NIP-07 │
        │  hf-import/comment/report│      │  static bundle gateway    │
        └───────────────┬──────────┘      └───────────┬───────────────┘
                        │  share @openweights/core (packages/core)
                        │  kind-2003 events · BEP-3 metainfo · magnet ·
                        │  v1 infohash (SHA-1) · SHA-256 verification
                        ▼
        ┌──────────────────────────────────────────────────────────┐
        │        BitTorrent (DHT + web seeds) — any client          │
        │  magnet:?xt=urn:btih:<infohash>&dn=...&ws=<webseed>      │
        └──────────────────────────────────────────────────────────┘

        ┌──────────────────────────────────────────────────────────┐
        │  server/relay (ow-relay): self-hostable minimal relay    │
        │  NIP-01 EVENT/REQ/EOSE/OK/CLOSE · NIP-09 deletion ·      │
        │  --data <file> JSON persistence · --help self-hosting    │
        └──────────────────────────────────────────────────────────┘
```

## Quickstart

```bash
pnpm install                # install workspace deps
pnpm -r build                # build every package
```

Start a local relay (self-hosted, durable):

```bash
node server/relay/dist/index.js --port=7284 --data=/var/lib/ow-relay/events.json
node server/relay/dist/index.js --help   # documents self-hosting
```

Preview the web client:

```bash
pnpm --filter @openweights/web preview   # serves the built static bundle
```

CLI examples (every command prints JSON for agents):

```bash
# publish a local model directory as a signed kind-2003 event
ow publish ./model-dir \
  --id openweights/demo-model --title "Demo Model" \
  --license apache-2.0 --arch llama --quant Q4_K_M --params 8B \
  --nsec <nsec1...|64-hex> --relays ws://127.0.0.1:7284 \
  --webseed http://my-seed.example/files/ --out ./out

# publishes a BEP-52 hybrid (v1+v2) torrent; default public UDP trackers are
# added (override: --tracker <url>... / --no-default-trackers)

# prefill from a Hugging Face repo (metadata; no download required).
# Records the commit sha as `revision`, upstream LFS sha256 per file, formats,
# size, and a flat web seed https://huggingface.co/[datasets/]<id>/resolve/<sha>/
# (HF_TOKEN env is passed through for gated/private repos)
ow hf-import meta-llama/Llama-3-70B
ow hf-import HuggingFaceFW/fineweb-edu --dataset
ow publish ./model-dir --id meta-llama/Llama-3-70B --from-hf meta-llama/Llama-3-70B --nsec ...
# local bytes must match the pinned upstream revision, or publish fails
ow publish ./ds-dir --from-hf acme/corpus --dataset --nsec ...
ow publish ./my-data --id me/my-data --type dataset --nsec ...   # formats auto-detected

# search / info / download / verify
ow search "qwen 72b" --relay ws://127.0.0.1:7284
ow info openweights/demo-model --relay ws://127.0.0.1:7284
ow download openweights/demo-model --dir ./models --relay ws://127.0.0.1:7284
ow download meta-llama/Llama-3-70B --revision <sha> --author <npub> --dir ./models --relay ws://127.0.0.1:7284
ow verify --event-file out/openweights-demo-model.event.json --dir ./models

# social: comment (2004), seeding status (2005), report (1984 NIP-56)
ow comment openweights/demo-model --content "works great" --nsec ... --relay ws://127.0.0.1:7284
ow seed-status openweights/demo-model --nsec ... --relay ws://127.0.0.1:7284
ow report openweights/demo-model --type spam --nsec ... --relay ws://127.0.0.1:7284

# Torznab indexer for Sonarr/Radarr/Prowlarr-style automation
ow torznab --port 9117 --relay ws://127.0.0.1:7284
curl "http://127.0.0.1:9117/api?t=caps"
curl "http://127.0.0.1:9117/api?t=search&q=demo"
ow torznab --port 9117 --relay ws://127.0.0.1:7284 --json   # JSON mode for agents
```

## Security & privacy model

- **NIP-07 in the browser**: the web client signs with an extension when
  present; otherwise it generates a local nsec kept in localStorage with a
  clear warning. Keys never leave the client.
- **Strict signature verification** (PRD §6): every ingest path — the pool
  client, the relay server, and the event parser — runs nostr-tools
  `verifyEvent` and rejects/drops bad-signature events. Unverified or
  hash-mismatched publishers are flagged in the UI.
- **Tor / proxy notes**: the CLI and web client speak plain WebSocket;
  route them through Tor (e.g. `torsocks node apps/cli/dist/cli.js ...`) or
  your own proxy for privacy. No telemetry, no analytics, no phone-home
  endpoints exist anywhere in this codebase.
- **Hash verification**: downloads are SHA-256-verified against the hashes
  published in the kind-2003 event; tampered files are reported as `tampered`
  with a non-zero exit code.

## PRD requirement → implementation map

| PRD section | Requirement | Implementation |
|---|---|---|
| §5.1 Publishing | Signed kind-2003 event: title, infohash, files+sizes, SHA-256, modelId, license/arch/quant/params, web seeds, categories | `packages/core/src/nip35.ts` (`createModelEvent`/`parseModelEvent`), `ow publish` |
| §5.1 | v1 + v2 (BEP-52) infohashes "where relevant" | v1 (SHA-1) implemented; v2 documented as optional extension — magnets pass through unchanged (see DESIGN.md §6) |
| §5.1 | One-click publish from local files or Hugging Face repo | `ow publish <dir>` + `ow hf-import` / `ow publish --from-hf` prefill |
| §5.2 Discovery | Query relays for kind 2003; filters by name/org, license, arch, recency | `RelayPool.query`, `ow search`, web Discover/Search |
| §5.2 | Web-of-trust filtering | Follow-list filter in web client (kind 10000-style WoT) |
| §5.3 Download | Magnet from event, web seeds, resume, auto SHA-256 verify | `ow download` (BEP-19 streaming, resume, verification), `ow verify` |
| §5.4 Social | Comments (2004), seeding status (2005), report (1984), mute | `ow comment`, `ow seed-status`, `ow report`; web threads + trust badges |
| §5.5 Agents | CLI with JSON output; Torznab endpoint; simple agent API | all `ow` commands print JSON; `ow torznab` serves `/api?t=caps|search|tvsearch` (+ `--json`) |
| §4 Relays | Self-hostable relay | `server/relay` (`ow-relay`): NIP-01 + NIP-09 deletion, `--data` persistence, strict sig verification |
| §6 Privacy | No telemetry, keys stay client-side, Tor/proxy support | no network calls except user-chosen relays + optional Hugging Face API |
| §6 Security | Strict signature verification, low-trust warnings | `verifyEvent` everywhere; UI trust badges |
| §10 Success | Publish → discover → download with zero websites | verified live in `docs/verification/e2e-run.log` |

## Verification

The full live transcript (publish → search → info → download → verify,
tamper detection, missing-file detection) is committed at
`docs/verification/e2e-run.log`. The exact commands it ran:

```bash
nohup node server/relay/dist/index.js --port=7777 > /tmp/ow-relay.log 2>&1 &
nohup node scripts/ow-static-server.mjs /tmp/ow-fixture 8099 > /tmp/ow-http.log 2>&1 &

node apps/cli/dist/cli.js publish /tmp/ow-fixture \
  --id openweights/demo-model --title 'OpenWeights Demo' \
  --license apache-2.0 --arch llama --quant Q4_K_M --params 8B \
  --nsec <64-hex> --relays ws://127.0.0.1:7777 \
  --webseed http://127.0.0.1:8099/ --out /tmp/ow-out

node apps/cli/dist/cli.js search demo-model --relay ws://127.0.0.1:7777
node apps/cli/dist/cli.js info openweights/demo-model --relay ws://127.0.0.1:7777
node apps/cli/dist/cli.js download openweights/demo-model --dir /tmp/ow-dl --relay ws://127.0.0.1:7777
node apps/cli/dist/cli.js verify --event-file /tmp/ow-out/ev.json --dir /tmp/ow-dl   # exit 0
# one-byte tamper of a downloaded file, then:
node apps/cli/dist/cli.js verify --event-file /tmp/ow-out/ev.json --dir /tmp/ow-dl   # tampered, exit 1
# delete a file, then:
node apps/cli/dist/cli.js verify --event-file /tmp/ow-out/ev.json --dir /tmp/ow-dl   # missing, exit 1
```

Torznab live output (kind-2003 event → Torznab item):

```console
$ curl "http://127.0.0.1:9118/api?t=search&q=demo"
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:attr="http://www.newznab.com/DTD/2010/feeds/attributes/">
  <channel>
    <title>OpenWeights</title>
    <item>
      <title>OpenWeights Demo</title>
      <link>magnet:?xt=urn:btih:d4544bb1589f0864804ea7e4f8be570f8f4ca038&amp;dn=openweights%2Fdemo-model&amp;xl=65549</link>
      <pubDate>Fri, 11 Dec 2026 18:25:50 GMT</pubDate>
      <size>65549</size>
      <category xbtid="2000" name="AI Models" />
      <attr name="infohash">d4544bb1589f0864804ea7e4f8be570f8f4ca038</attr>
      ...
    </item>
  </channel>
</rss>
```

## Tests

```bash
pnpm --filter @openweights/core test   # protocol unit tests
pnpm --filter @openweights/cli test    # CLI tests (torznab XML + hf-import parser + social)
pnpm --filter @openweights/e2e test     # local e2e smoke (no internet)
```

## License

MIT (PRD §6 "MIT or GPL-3.0+").