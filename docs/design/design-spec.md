# OpenWeights Design Specification

**Version:** 1.0  
**Date:** 2026-12-11  
**Design System:** OpenWeights Dark (Stitch asset 14324656414286634672)  
**Project:** projects/3750911581138476134  

## Design System Tokens

### Colors

| Token | Hex | Usage |
|-------|-----|-------|
| Background | `#0A0E14` | Dark background, all surfaces |
| Surface elevated | `#111827` | Cards, inputs, panels |
| Primary | `#22D3EE` | Cyan accent — primary actions, active states, links |
| Secondary | `#4ADE80` | Green accent — verification, success, online status |
| Warning | `#F59E0B` | Unverified badges, warnings, caution states |
| Error | `#EF4444` | Offline, tamper detection, errors |
| Border | `#1F2937` | 1px borders, card dividers |
| Text primary | `#E5E7EB` | Primary text |
| Text secondary | `#9CA3AF` | Secondary text, metadata |
| Text placeholder | `#6B7280` | Placeholder text |

### Typography

- **Body font:** Inter (regular 400, medium 500, semibold 600)
- **Headline font:** Space Grotesk (semibold 600, bold 700)
- **Label font:** Space Mono (regular 400, medium 500) — monospace for all hashes, infohashes, technical metadata
- Base size: 14px; small 12px; large 16px; headline 24–32px

### Spacing

- Base unit: 4px
- Scale: 4, 8, 12, 16, 24, 32, 48, 64, 96
- Card padding: 16px or 24px
- Section gap: 24px or 32px

### Roundness

- **Radius:** 8px (ROUND_EIGHT) — buttons, cards, inputs
- **Small radius:** 4px (ROUND_FOUR) — chips, tags, badges
- **Full radius:** 9999px (ROUND_FULL) — avatars, status dots

## Component Inventory

### Buttons

| Variant | Style |
|---------|-------|
| Primary | Background `#22D3EE`, text `#0A0E14`, semibold, radius 8px, padding 10px 20px |
| Secondary | Border `#1F2937`, background transparent, text `#E5E7EB`, radius 8px |
| Ghost | Text only, hover background `#1F2937` |
| Disabled | Opacity 0.5, cursor not-allowed |

States: default / hover (brighten bg 10%) / focus (ring `#22D3EE` 2px offset) / disabled (opacity 0.5).

### Cards

- Background `#0A0E14` or elevated `#111827`
- Border 1px `#1F2937`; radius 8px; padding 16px or 24px
- Shadow: `0 4px 6px -1px rgba(0, 0, 0, 0.3)`

### Badges & Chips

- Radius 4px; padding 4px 8px; font size 12px semibold
- **Verified badge:** background `#4ADE80`, text `#0A0E14`, check icon
- **Unverified badge:** background `#F59E0B`, text `#0A0E14`
- **License chip:** background `#1F2937`, text `#9CA3AF`
- **Quantization / params chip:** background `#1F2937`, text `#9CA3AF`

### Inputs

- Background `#111827`, border 1px `#1F2937`, text `#E5E7EB`
- Radius 8px, padding 10px 16px; focus border `#22D3EE`
- Monospace variant for hashes / infohashes / relay URLs / keys

### Status Dots

- **Online:** `#4ADE80` · **Connecting:** `#F59E0B` · **Offline:** `#EF4444`
- Size: 8px diameter

### Loading Indicator

- Pulsing cyan/green dot + monospace text (e.g. "querying relays...")

## Screen Inventory

All screens use the shared **OpenWeights TopNavBar** and the **OpenWeights Dark** design system.

### 1. Discover Feed

**Screen ID:** `ae0343173201494cb4b1651355a954f5`  
**Canvas URL:** https://stitch.google.com/projects/3750911581138476134?node-id=ae0343173201494cb4b1651355a954f5  
**Device:** DESKTOP (2560x2048)

**Layout**
- TopNavBar: brand "OpenWeights" (left), Web-of-Trust segmented filter (All / Follows / Follows-of-follows, center), search input (right)
- Main: responsive grid of model cards (2–3 columns on desktop)

**Model card** (each shows):
1. Model title (e.g. "Llama 3 70B Instruct")
2. org/model ID in monospace (e.g. `meta-llama/Llama-3-70B`)
3. Verification badge: Verified (`#4ADE80`) or Unverified (amber)
4. License tag chip
5. Quantization + params chips (e.g. "Q4_K_M", "70B", "FP16", "8x22B")
6. Seeder/leecher count (e.g. "142 seeders · 18 leechers")
7. Monospace infohash (e.g. `btih:8f4a...91c2`)
8. Primary "Download magnet" button (cyan) + secondary "Verify" outline button

**Sample data:** meta-llama/Llama-3-70B, mistralai/Mixtral-8x22B-v0.1, Qwen/Qwen2.5-72B-Instruct, deepseek-ai/DeepSeek-R1-Distill-Qwen-32B, google/gemma-2-27b-it, microsoft/phi-4

### 2. Search Results

**Screen ID:** `f1fac192bbcc49328284e7d1f446ab24`  
**Canvas URL:** https://stitch.google.com/projects/3750911581138476134?node-id=f1fac192bbcc49328284e7d1f446ab24  
**Device:** DESKTOP (2560x2048)

**Layout**
- TopNavBar: brand + `kind:2003` badge, search input with query "llama 3 70b q4", utility icons
- Two-column: left filter sidebar + main results area

**Left sidebar filters**
- Web-of-Trust scope: segmented (All, Follows, Follows-of-follows)
- License: multi-select (MIT, Apache-2.0, Llama Community)
- Architecture: transformer, moe
- Quantization: Q4_K_M, Q5, FP16
- Sort by: Recency / Seed count / Swarm health

**Main results**
- Result count header ("Showing 5 results for \"llama 3 70b q4\"") + "querying relays..." loading indicator
- Dense result rows: title, org/model ID, verification badge, license tag, quantization+params chips, seeder/leecher count, monospace infohash with copy icon, Download magnet + Verify actions

### 3. Model Detail

**Screen ID:** `99401810b268431dac0f6c4b06281ceb`  
**Canvas URL:** https://stitch.google.com/projects/3750911581138476134?node-id=99401810b268431dac0f6c4b06281ceb  
**Device:** DESKTOP (2560x2364)

**Layout**
- Header: title "Llama 3 70B Instruct", org/model `meta-llama/Llama-3-70B`, green verification banner ("Verified: SHA-256 hashes match official Hugging Face values")
- Actions: primary "Download magnet" (cyan), secondary "Copy magnet", "Open in torrent client", "Re-verify"
- Body two-column: metadata panel (license, architecture, quantization Q4_K_M, parameter count 70B, webseed URLs in monospace) + Nostr event panel (kind-2003 event ID, publisher pubkey truncated, Schnorr signature, relay sources — all monospace)

**File list table** (name, size, SHA-256 monospace, verification icon):
- Verified rows: green checkmark
- Tamper example: amber warning row on `tokenizer_config.json` showing hash mismatch

### 4. Publish Wizard

**Screen ID:** `00cc3c4164ba4571a95c7621fe4b896d`  
**Canvas URL:** https://stitch.google.com/projects/3750911581138476134?node-id=00cc3c4164ba4571a95c7621fe4b896d  
**Device:** DESKTOP (2560x3236)

**Layout**
- 4-step horizontal indicator: 1 Source, 2 Metadata (active, cyan), 3 Hashes, 4 Review & Sign
- Two-column: form fields (left) + live kind-2003 event JSON preview panel (right, monospace, signature status badge unsigned/pending)

**Metadata step fields**
- Title, Model ID (`org/model` with prefix icon), License select, Architecture select
- Quantization chips (Q4_K_M, Q5_K_M, Q8_0, FP16), Parameter count
- Infohash v1/v2 monospace input with BEP-3 / BEP-52 toggle
- File list table with sizes (add/edit rows)
- Official SHA-256 hash inputs (monospace)
- Webseed URLs tag input (optional), Categories/tags tag input

**Action bar:** Back (secondary), Next (primary cyan), disabled "Sign & Publish" with lock icon

### 5. Settings

**Screen ID:** `22ce01ef30ba460eb23d3d7d6a5599d7`  
**Canvas URL:** https://stitch.google.com/projects/3750911581138476134?node-id=22ce01ef30ba460eb23d3d7d6a5599d7  
**Device:** DESKTOP (2560x3364)

**Layout**
- Left sidebar nav: General, Relays (active), Keys (active), Privacy, About + pool health indicator
- Main content, three sections:

**Relays section**
- Relay pool table: URL (monospace ws:// / wss://), status dot (Online green / Connecting amber / Offline red), latency ms (monospace), event count (monospace), row actions (edit icon, dismiss icon)
- Sample: `wss://relay.damus.io`, `wss://nos.lol`, `wss://relay.openweights.org`, `ws://localhost:7777`
- Add relay: monospace input (`wss://...`) + cyan "Add relay" button

**Keys section**
- NIP-07 browser extension identity: green "Connected" badge + npub in monospace
- nsec import area: amber warning banner ("nsec never leaves your client; use with caution"), masked key display with show/copy toggle, "Rotate / generate new key" action

**Privacy section**
- Toggles: No telemetry (enabled), Tor / proxy support, Offline cache

## Implementation Checklist

The web app must match all of the following:

- [ ] TopNavBar shared component (brand, kind:2003 badge, WoT filter, search, utility icons)
- [ ] All color tokens above (background #0A0E14, primary #22D3EE, secondary #4ADE80, warning #F59E0B, error #EF4444, border #1F2937, text #E5E7EB/#9CA3AF/#6B7280)
- [ ] Typography: Inter body, Space Grotesk headlines, Space Mono for all hashes/IDs/URLs/keys
- [ ] 4px spacing scale; 8px card radius; 4px chip radius; 8px status dots
- [ ] Button variants (primary/secondary/ghost/disabled) with hover/focus states
- [ ] Card component with border, shadow, padding
- [ ] Verification badge (verified/unverified) and chip components
- [ ] Status dots (online/connecting/offline)
- [ ] Loading indicator ("querying relays...")
- [ ] Discover Feed: card grid + WoT segmented filter
- [ ] Search Results: filter sidebar + dense result rows + result count
- [ ] Model Detail: verification banner, magnet actions, file table with per-file SHA-256 verification + tamper warning state, Nostr event panel
- [ ] Publish Wizard: 4-step indicator, all kind-2003 metadata fields, BEP-3/BEP-52 infohash toggle, live JSON preview, Sign & Publish
- [ ] Settings: relay pool table with status/latency, add relay, NIP-07 + nsec key handling with security warning, privacy toggles

## Exported Artifacts

Stitch generated all 5 screens with the OpenWeights Dark design system applied. The Stitch API returns HTML and PNG screenshots as download URLs that require the Stitch OAuth token; direct browser capture of the canvas URLs was blocked by network restrictions in this environment. The Canvas URLs above are the canonical visual source of truth; the design-spec above is the implementation-ready contract.

**Design system asset:** `assets/14324656414286634672` (OpenWeights Dark)

**Screen IDs:**
- Discover Feed: `ae0343173201494cb4b1651355a954f5`
- Search Results: `f1fac192bbcc49328284e7d1f446ab24`
- Model Detail: `99401810b268431dac0f6c4b06281ceb`
- Publish Wizard: `00cc3c4164ba4571a95c7621fe4b896d`
- Settings: `22ce01ef30ba460eb23d3d7d6a5599d7`

---

**End of design specification**