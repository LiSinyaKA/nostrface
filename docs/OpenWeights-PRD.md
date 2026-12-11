# Project Requirements Document
**Project Name (working):** NostrFace / Sovereign Models / NIP-35 AI Archive  
**Codename:** OpenWeights  

## 1. Vision
A fully Nostr-native, censorship-resistant discovery and coordination layer for open-weight AI models and datasets.  
Users publish and discover verified BitTorrent magnets via signed NIP-35 (kind 2003) events. Actual file transfer remains BitTorrent (DHT + optional web seeds). No central indexer is required for the system to function.

## 2. Goals
- Publish and discover AI model torrents entirely through Nostr.
- Cryptographic verification of files against official hashes (Hugging Face SHA-256 or equivalent).
- Work with zero reliance on any single website or server.
- Agent- and human-friendly (CLI + clean UI).
- Compatible with existing torrent clients and *arr stacks where possible.
- Strong privacy and opsec defaults.

## 3. Non-Goals
- Hosting the actual model weights.
- Becoming a general-purpose torrent site for movies/TV.
- Replacing BitTorrent as the transport layer.
- Mandatory accounts or KYC of any kind.

## 4. Architecture Decision

**Recommendation: Client-first (with optional lightweight web gateway), not a traditional centralized website.**

A pure website recreates the exact centralization problem being solved. The core should be a **client application** (web app + CLI, optionally desktop) that talks directly to Nostr relays. A simple static or self-hostable web front-end can exist purely for onboarding and discovery, but it must not be required.

| Component              | Type                  | Required? | Notes |
|------------------------|-----------------------|-----------|-------|
| Core client            | Web app (NIP-07) + CLI | Yes      | Primary interface. Runs in browser or terminal. |
| Desktop app            | Tauri / Electron      | Later    | Optional native experience. |
| Local indexer          | Self-hosted (Go/Rust) | Optional | Power users + *arr integration (Torznab). |
| Public web gateway     | Static / minimal      | Optional | Onboarding only. Can be taken down without killing the network. |
| Relays                 | Existing + dedicated  | Yes      | Users choose their own. Specialized torrent relays encouraged. |

**Primary user experience = Client App** (web + CLI).  
The website is only a convenience layer.

## 5. Functional Requirements

### 5.1 Publishing (Kind 2003)
- Create a signed NIP-35 event containing:
  - Title
  - Infohash (`x` tag)
  - File list + sizes
  - Official SHA-256 hashes (custom tag or structured content)
  - Model ID (e.g. `org/model`)
  - License, architecture, quantization, parameter count
  - Optional web-seed URLs
  - Categories / tags
- Support both v1 and v2 (BEP-52) infohashes where relevant.
- One-click publish from local files or from an existing Hugging Face repo.
- Optional proof-of-seeding (later phase).

### 5.2 Discovery & Search
- Query relays for kind 2003 events.
- Filter by:
  - Web of Trust (follows, follows-of-follows)
  - Model name / org
  - License
  - Architecture
  - Seed count / swarm health (if reported)
  - Recency
- Full-text search (local indexer or relay NIP-50).
- Display seeders/leechers when available (via DHT lookup or reported stats).

### 5.3 Download & Verification
- Generate magnet link from the event.
- Launch in user’s preferred torrent client, or use built-in WebTorrent / native client.
- Automatic SHA-256 verification of downloaded files against the hashes published in the Nostr event.
- Support web seeds for fast initial downloads.
- Resume and partial downloads.

### 5.4 Social & Coordination
- Kind 2004 comments on models.
- Zaps to seeders / publishers.
- “I’m seeding this” status events (optional kind).
- Report / mute spam or bad uploads via standard Nostr mechanisms + local filters.

### 5.5 Agent & Developer Interfaces
- CLI with clear commands:
  - `search "qwen 72b"`
  - `publish ./model-dir`
  - `download org/model`
  - `verify`
- Machine-readable output (JSON).
- Optional Torznab endpoint (via local indexer) for Sonarr/Radarr-style automation.
- Simple API for AI agents.

## 6. Non-Functional Requirements
- **Censorship resistance**: Must work if all public websites and most relays are blocked.
- **Privacy**: No telemetry. Nostr keys never leave the client. Optional Tor/proxy support.
- **Performance**: Search results in <2s on a local indexer; acceptable latency on pure relay queries.
- **Security**: Strict signature verification. Clear warnings on unverified or low-trust uploads.
- **Offline-first**: Local cache of previously seen events.
- **Open source**: MIT or GPL-3.0+.

## 7. User Stories (Core)
- As a model publisher, I want to sign and publish a verified magnet for my model so it remains available even if Hugging Face or any website disappears.
- As a user, I want to search for “Llama 3 70B Q4” and only see results from people I follow (or their follows).
- As an AI agent, I want a CLI command that returns a verified magnet + hashes so I can download a model without any human interaction.
- As a privacy-focused user, I want the entire flow to work over Tor with no central server involved.
- As a power user, I want to run my own indexer and point Sonarr at it.

## 8. Suggested Tech Stack
- **Frontend**: Svelte or React + Nostr libraries (nostr-tools / nostr-sdk)
- **CLI**: Rust or Go
- **Local indexer**: Go (similar to Lighthouse/Athanor) or Rust
- **Torrent**: WebTorrent (browser) + libtorrent bindings (desktop/CLI)
- **Signing**: NIP-07 (browser) + nsec handling in CLI (with strong warnings)
- **Packaging**: Static web + single binary CLI

## 9. Phased Roadmap

**Phase 1 – MVP (Client + Publishing)**  
Web client + CLI that can publish and browse kind 2003 events for AI models, generate magnets, and do basic hash verification.

**Phase 2 – Discovery & Trust**  
Web of Trust filtering, better search, local indexer, swarm health reporting.

**Phase 3 – Polish & Integration**  
Torznab, agent-friendly features, desktop app, web-seed automation, seeding incentives (zaps).

**Phase 4 – Ecosystem**  
Bridges from Pirate Face / OpenFace / Hugging Face, dedicated relays, documentation for self-hosting.

## 10. Success Criteria
- A user can publish a model and another user can discover + download it with zero websites involved.
- At least one public relay reliably serves the events.
- CLI is usable by both humans and agents.
- Hash verification catches tampered files.
- The system remains functional if the optional web gateway is completely offline.

---

**Summary**  
This is a **client-first** project. The optional website is only for marketing and easy onboarding — the real product is the Nostr client (web + CLI) that anyone can run independently.
