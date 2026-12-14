# NostrFace Changelog

All notable shipments across `nostrface.co`, the `nf` CLI (`nostrface/nostrface`), the standalone Go CLI (`nostrface/nf-go`), and the standalone Rust CLI (`nostrface/nf-rs`).

---

## 2026-12-14 — Sovereign P2P & Interop Sprint

### 1. Single-Binary Go CLI (`nostrface/nf-go`) — `v0.1.0` Public Release (`b6b8d93` → `0c61423`)
- Published standalone Go repository + `v0.1.0` release tag: **https://github.com/nostrface/nf-go** (24 MB static binary, zero Node.js dependency, 12/12 Go test packages passing with `-race`).
- **Native BitTorrent P2P Engine**: Wired `anacrolix/torrent` (TCP, uTP, DHT, trackers, upload/download rate limits) with a custom virtual BEP-47 `.pad/*` chunk store (zero `.pad/` files written to disk; BEP-52 `TorrentOffset` alignment).
- **Audited Constant-Time Crypto**: Replaced custom `math/big` signing with `btcec/v2/schnorr` for BIP-340 Nostr events.
- **Full Command Parity**: Live seeding wired across `nf seed`, `nf cross-seed`, `nf pull --seed`, `nf seed-hf-cache`, and `nf pledge`, plus `nf serve`/`hf-proxy` (`HF_ENDPOINT`), BEP-47/52 `--slice` pull/seed/`seed-status`, `["ipfs", "<cid>"]` gateway fallback + `nf import 6529`, and persistent `(dev:ino:size:mtime)` hash caching.
- **CI & 5-Platform Releases**: GitHub Actions CI (`ubuntu-latest`, `macos-latest`) + `v*` cross-compiled `CGO_ENABLED=0` release workflow (`linux/amd64`, `linux/arm64`, `darwin/amd64`, `darwin/arm64`, `windows/amd64` + `SHA256SUMS`).

### 2. Decentralized BEP-47/52 Slice Seeding (`fb797ad`)
- Anyone with a normal laptop or small VPS can now seed **4–8 GB piece-aligned slices** of massive 70B+ / 400B+ models without storing the full weights:
  - `nf pull jondurbin/bagel-34b-v0.2 --slice s03 --seed`
  - `nf seed-status <infohash> --slice s03 --nsec $NF_NSEC` (signed `kind:2005` slice receipt)
- Added **Swarm & Slices** coverage UI on model detail pages with segmented slice bars, expandable file lists, and one-click per-slice `Copy CLI`.

### 3. Stateless BEP-19 WebSeed & Drop-In Hugging Face URLs (`e807da9`, `0edb94e`)
- **Drop-in URL replacement**: Swap `huggingface.co` → `nostrface.co` on any indexed model or dataset:
  - `https://nostrface.co/jondurbin/bagel-34b-v0.2`
  - `https://nostrface.co/datasets/cais/mmlu`
- **Stateless BEP-19 WebSeed (`/ws/`)**: Cloudflare Worker streams virtual zero-byte `.pad/*` files with `200`/`206 Range` in O(1) RAM and `302`-redirects real weight files to upstream CDN (preserving nested subdirectories).
- **Cleaner CLI UX**: `nf pull <org>/<repo> --seed` now defaults to `./<org>/<repo>` (no `--dir` or 40-char `--revision` clutter).

### 4. PirateFace `PACKING_SPEC` v1 & OpenAgents Cross-Seeding (`f0c6fed`)
- Full deterministic cross-seeding interop across **OpenFace**, **PirateFace (`PACKING_SPEC.md` v1)**, and **NostrFace** — same bytes, same infohashes, zero duplicate disk.
- Added indexed `.pad/<n>-<len>` packing, PirateFace piece-length ladder (256 KiB–64 MiB), 1-file multi-file matching, and auto-discovery of `~/.openagents/models` alongside Hugging Face, Ollama, LM Studio, and ModelScope.

### 5. IPFS Fallback Support (`6529-ai` Integration) (`0e69a2a`, `1c7fd7d`)
- Added `["ipfs", "<cid>"]` tags on NIP-35 `kind:2003` events (`nf publish --ipfs <cid>` and `nf import 6529`).
- `nf pull` automatically appends SHA-256-verified IPFS gateway fallbacks after primary WebSeeds.
- Web UI displays `ipfs://<cid>` + gateway pills on clearnet (strictly hidden on Tor `.onion` to prevent clearnet leaks).
- Tightened `nf import 6529` to require exact `(repo + revision)` or **full weight-shard SHA-256 match** (zero false positives from shared `tokenizer.json` or frozen layers).

### 6. Production Seeder Stability & CLI Docs (`fb797ad`, `0e69a2a`)
- Fixed `nf cross-seed --daemon` watch-rescan I/O churn (eliminated redundant 30-minute full-disk re-hashing/re-verification via `fileHashCache` + `failedSwarmFingerprints`).
- Verified live seedbox throughput (`7.41 GB` real P2P uploads across 5 swarms on seedbox; loopback `WebTorrentEngine` verified at `5 MiB/s` cap).
- Updated `nostrface.co/cli` with slice seeding, `nf import 6529`, clean `./<org>/<repo>` pull commands, stateless `/ws/` BEP-19 WebSeed, and `nostrface/nf-go`.

### 7. Local `HF_ENDPOINT` Proxy (`nf serve` / `nf hf-proxy`) (`c523d39`)
- Drop-in local Hugging Face Hub shim (`127.0.0.1:8765`) for `transformers`, `vLLM`, `diffusers`, and `huggingface-cli`:
  - `nf serve --port 8765`
  - `HF_ENDPOINT=http://127.0.0.1:8765 huggingface-cli download Qwen/Qwen3-0.6B-FP8`
- Resolves models & datasets live from Nostr `kind:2003` relays (`/api/{models|datasets}/{repo}`, `/tree/{rev}`, `HEAD`/`GET /resolve/{rev}/{path}` with `206 Range`), fetches single files via BEP-47/52 BitTorrent P2P + WebSeed/IPFS fallback, verifies SHA-256 before serving (`502` on tamper), caches locally, and transparently falls back to `huggingface.co` for unindexed repos (disable with `--no-upstream`).

### 8. Single-Binary Rust CLI (`nostrface/nf-rs`) — `v0.1.0` Public Release (`86799e0` → `2697389`)
- Published standalone Rust repository + `v0.1.0` release tag: **https://github.com/nostrface/nf-rs** (15 MB native binary, zero Node.js dependency, 239/239 workspace tests passing across 30 suites).
- **Native BitTorrent P2P Engine**: Wired `librqbit` 9.1.0 (`rust-tls`, TCP, uTP, DHT, BEP-9 magnet metadata, tracker announces, upload/download byte-rate limiting) with native virtual BEP-47 `.pad/*` support (zero `.pad/` files written to disk) across `nf pull`, `nf pull --seed`, `nf seed`, `nf cross-seed`, `nf seed-hf-cache`, and `nf pledge`.
- **Full Feature Parity**: Added `nf serve`/`hf-proxy` (`HF_ENDPOINT`), BEP-47/52 `--slice` selective pull/seed/`seed-status`, `["ipfs", "<cid>"]` gateway fallback + `nf import 6529`, watch-rescan `fileHashCache` + `failedSwarmFingerprints` dedup, PirateFace `PACKING_SPEC v1`, and OpenAgents (`~/.openagents/models`) store auto-discovery.
- **Verified Crypto & TLS**: Audited `k256` BIP-340 Schnorr signing/verification over raw 32-byte NIP-01 event IDs, `rustls` WebSocket (`tungstenite`), and streaming HTTPS (`ureq`) with 64 KiB buffered WebSeed downloads.
- **CI & 5-Platform Releases**: GitHub Actions CI (`ubuntu-latest`, `macos-latest`) + `v*` native release workflow (`x86_64/aarch64 Linux`, `x86_64/aarch64 macOS`, `x86_64 Windows` + `SHA256SUMS`).

### 9. Web OG/SSR Polish & Community Seeding
- Cleaned OG/SSR/`llms.txt`/`install.sh` pull commands across `nostrface.co` to `nf pull <org>/<repo> --seed` (dropped verbose `--revision <40-hex>` / `--dir ./models`).
- Updated `nostrface.co/cli` to highlight both single-binary `nostrface/nf-rs` and `nostrface/nf-go` alongside `nf serve` (`HF_ENDPOINT`).
- Added live seedbox support for the first organic third-party release (`MorbidCorp/morbi-v1.0.0`, 339 MB LoRA).

---

## 2026-12-13 — Autopilot Seeder, Docker & Search UX

- **Autopilot Seeder (`nf pledge`)** (`0d97eeb`, `0b8d3bd`, `aa0eaf6`): Interactive wizard with disk budget (`--disk 50G`), upload cap (`--upload-limit 5M`), scarcity-ranked rescue picking, boot autostart (`systemd`/`launchd`), and immediate per-model seeding as each rescue finishes.
- **Multi-Arch Docker Seeder** (`63dbae3`): `ghcr.io/nostrface/nf` (`amd64` + `arm64`) one-liner for homelabs & NAS boxes.
- **Global Search Palette & Web Polish** (`e6c0503`, `83cd320`, `01c5d24`): Live KPI strip + 3D swarm map card, `/` or `Cmd+K` global command palette, `/search` defaults to `all` types + indexes infohashes.

---

## X / Social Post Angles (Draft Hooks)

1. **Drop-in HF URLs + Stateless BEP-19 WebSeed**
   > Replace `huggingface.co` with `nostrface.co` in any model or dataset URL.
   > `nostrface.co/jondurbin/bagel-34b-v0.2`
   > Signed on Nostr (`kind:2003`), verified by SHA-256, backed by a stateless BEP-19 WebSeed (`/ws/`) and BitTorrent v1+v2 swarms. Zero accounts. Zero gatekeepers.

2. **Decentralized Slice Seeding (BEP-47/52)**
   > You don't need a 400 GB rig to keep 70B+ open weights alive.
   > `nf pull jondurbin/bagel-34b-v0.2 --slice s03 --seed`
   > Pull and seed a single ~7 GB piece-aligned BEP-47/52 slice from your laptop. Swarm coverage updates live on `nostrface.co`.

3. **Single-Binary Go CLI (`nf-go`)**
   > Shipped `nf-go` — a single 24 MB native Go binary for NostrFace. No Node.js, no runtime bloat.
   > Native BitTorrent (`anacrolix/torrent` + virtual BEP-47 `.pad/*`), constant-time BIP-340 Schnorr (`btcec/v2`), zero-disk cross-seeding across HF / Ollama / LM Studio / OpenAgents.
   > `github.com/nostrface/nf-go`

4. **Cross-Ecosystem Interop (OpenFace + PirateFace + OpenAgents + IPFS)**
   > Open-weight preservation shouldn't fragment into silos.
   > NostrFace now cross-seeds OpenFace, PirateFace (`PACKING_SPEC v1`), and OpenAgents (`~/.openagents/models`) deterministically with 0 extra disk — plus SHA-256-verified IPFS gateway fallbacks. One swarm, many mirrors, uncensorable.

5. **Three Native CLIs + Local `HF_ENDPOINT` Proxy (`nf`, `nf-go`, `nf-rs`)**
   > Pick your runtime: TypeScript (`nf`), single-binary Go (`nf-go`, 24 MB, `anacrolix/torrent`), or single-binary Rust (`nf-rs`, 15 MB, `librqbit` 9.x).
   > Or run `nf serve` and point `HF_ENDPOINT=http://127.0.0.1:8765` at any `transformers` / `vLLM` / `huggingface-cli` workflow to pull SHA-256-verified weights straight from Nostr + BitTorrent swarms.
   > `github.com/nostrface/nf-rs` · `github.com/nostrface/nf-go`
