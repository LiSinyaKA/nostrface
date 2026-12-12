# OpenWeights Design Specification (v2 — Terminal Archive, Light & Dark)

Canonical visual contract for `apps/web`, aligned with the Stitch v2 screens in [`docs/design/v2/`](v2/README.md) (`projects/3750911581138476134`).

## 1. Color System & Theming

Theme selection uses a 3-state data model (`system` | `light` | `dark`) persisted in `localStorage["color-scheme"]` (removed for `system`) and reflected into `<meta name="color-scheme">` via an inline pre-paint `<script>` in `apps/web/index.html` to prevent FOUC. CSS maps the meta tag onto `:root { color-scheme: ... }` and resolves all semantic tokens via `light-dark()`.

| Token | Light (`#f6f7f4` paper) | Dark (`#07090b` terminal) | Usage |
|---|---|---|---|
| `--ow-bg` | `#f6f7f4` | `#07090b` | Canvas background + 24px grid texture |
| `--ow-panel` | `#ffffff` | `#0d1114` | Primary panels, cards, tables, top bar |
| `--ow-panel-subtle` | `#f9faf8` | `#0a0e11` | Inset blocks, inputs, command bars |
| `--ow-panel-elevated` | `#eff2ed` | `#141b1f` | Hover states, subtle chips |
| `--ow-edge` | `#d5ddd6` | `#1c2a24` | 1px hairline borders |
| `--ow-edge-strong` | `#aebfb2` | `#2c4338` | Interactive borders, secondary buttons |
| `--ow-primary` | `#087a3e` | `#39ff88` | Primary CTA, active underlines, terminal accents |
| `--ow-on-primary` | `#ffffff` | `#04190c` | Text on primary button fills (WCAG AA+) |
| `--ow-ok` | `#087a3e` | `#39ff88` | Immortal swarms, valid signatures, verified hashes |
| `--ow-warn` | `#9a5b00` | `#ffb000` | Vulnerable swarms, claimed health, privacy notices |
| `--ow-danger` | `#c81e33` | `#ff5566` | Endangered swarms, destructive actions |
| `--ow-info` | `#096d90` | `#4dd8ff` | Datasets, Web-of-Trust, BEP-52 v2 indicators |
| `--ow-ink` | `#0d1512` | `#e6ede8` | Primary headings & body text |
| `--ow-ink-dim` | `#44554d` | `#9db1a4` | Secondary labels & metadata |
| `--ow-ink-faint` | `#5c6e65` | `#758c7e` | Eyebrows, captions, hashes |

Dark mode adds a subtle neon glow (`0 0 12px rgba(57, 255, 136, 0.22)`) to primary actions; light mode disables glow.

## 2. Typography & Assets (Zero External CDNs)

- **Headings / UI:** `Space Grotesk Variable` (self-hosted via `@fontsource-variable/space-grotesk`)
- **Data / Labels / Hashes / Buttons:** `JetBrains Mono Variable` (self-hosted via `@fontsource-variable/jetbrains-mono`), uppercase tracked (`tracking-wider` / `tracking-widest`) for eyebrows, badges, and buttons, `tabular-nums` for metrics.
- **Icons:** `lucide-react` SVG icons bundled locally.
- **Radii:** Crisp `4px` corners (`rounded` / `--radius-card: 4px`).

## 3. Shared Component Inventory (`apps/web/src/components/`)

- `TopNavBar.tsx` — Brand mark, primary nav (`aria-current="page"` bottom-border indicator), live probed relay status pill (`online/total relays`), `npub` chip, 2-state quick theme toggle, mobile drawer.
- `ui.tsx` — `Panel`/`Card`, `Button`, `Badge`, `Chip`, `StatTile` (with real mini bar series), `SurvivalBar`, `AsciiHealthBar`, `CopyCommand`, `StatusDot`, `LoadingLine`, `MonoInput`, `Segmented`, `Tabs` (`role="tablist"` / `aria-selected` bottom border).
- `HealthBadge.tsx` — `HealthBadge` (trusted solid vs claimed dashed vs unscraped), `TypeBadge` (`MODEL` / `DATASET`), `TrustBadge` (`VERIFIED` / `WEB-OF-TRUST` / `SHA-256` / `UNVERIFIED`).
- `ModelCard.tsx` — 2-column archive card with type/trust row, title, chips, swarm health + ASCII bar, `btih`/`btmh`, `MAGNET` + copyable `$ ow download` command.
- `ArchiveTable.tsx` — Keyboard-scrollable (`tabIndex={0}`, `role="region"`) dense index table shared across Discover and Search.
- `Pager.tsx` — `25 / 50 / 100` per-page selector, page numbers, and relay `until` cursor `Load older from relays`.

## 4. Screens (`apps/web/src/pages/`)

1. **Discover (`/`)** — Hero terminal search (`/` focus shortcut) + quick filters, 6 real-data KPI tiles + survival breakdown tile, Models/Datasets + WoT + Cards/Table toolbar, 2-column cards + right rail (Endangered + Recently published), Archive Index table below.
2. **Search (`/search`)** — Left facet sidebar with disjunctive counts (collapsible on mobile), URL-synced state, active removable chips, Cards/Table toggle, pagination.
3. **Model Detail (`/model/:infohash`)** — Breadcrumbs, badges, publisher `npub`, metadata chips + upstream revision link, CLI download/seed + Magnet/Seed/Zap bar, 2-col Swarm Health & Hybrid Torrent v1+v2 cards, tabbed Files / Comments / Seeding / Reports & Event section.
4. **Swarm (`/swarm`)** — Trusted+claimed vs Trusted-only toggle, 5 KPI tiles, survival breakdown bar + 4 clickable bucket tiles, Most endangered table, interactive client-side Pledge Disk calculator (`50 GB – 2 TB`), real format distribution panel.
5. **Publish (`/publish`)** — 4-step progress bar, file picker with WebCrypto SHA-256 table, Model/Dataset metadata + quantization presets, tracker config with IP privacy notice, NIP-07/local signing, sticky live kind-2003 JSON preview.
6. **Settings (`/settings`)** — Sticky section nav, Relays (with live ms latency probes), Keys, Web-of-Trust, Mute list, Offline Cache, 3-state Appearance selector (`System` / `Dark` / `Light`), Network/Privacy.
