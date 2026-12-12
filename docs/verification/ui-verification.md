# UI Verification Record (v2 Redesign — Dark, Light & Mobile)

Verified live against Vite dev server (`http://localhost:5173`) and local Nostr relay (`ws://127.0.0.1:7777`) seeded with models, datasets, hybrid v1+v2 events, and trusted/claimed kind-2005 tracker scrapes.

## Headless Chrome Run Summary

Executed via `.tmp/verify/v2-verify.mjs` (Playwright + system Chrome):

- **Console errors:** `0`
- **Console warnings:** `0`
- **Page errors:** `0`
- **External network requests (CDN check):** `0` (fonts & icons 100% self-hosted)
- **Dark background:** `rgb(7, 9, 11)` (`#07090b`)
- **Light background:** `rgb(246, 247, 244)` (`#f6f7f4`)
- **TopNavBar theme toggle:** verified both Dark → Light and Light → Dark update `<meta name="color-scheme">` and computed body background immediately
- **Mobile 390px overflow check:** `scrollWidth: 390`, `clientWidth: 390` (0px horizontal overflow)

## Captured Screenshots (`docs/verification/screenshots/`)

| Page | Dark (1440px) | Light (1440px) |
|---|---|---|
| Discover | [01-discover-dark.png](screenshots/01-discover-dark.png) | [01-discover-light.png](screenshots/01-discover-light.png) |
| Search | [02-search-dark.png](screenshots/02-search-dark.png) | [02-search-light.png](screenshots/02-search-light.png) |
| Model Detail | [03-model-detail-dark.png](screenshots/03-model-detail-dark.png) | [03-model-detail-light.png](screenshots/03-model-detail-light.png) |
| Swarm | [04-swarm-dark.png](screenshots/04-swarm-dark.png) | [04-swarm-light.png](screenshots/04-swarm-light.png) |
| Publish | [05-publish-dark.png](screenshots/05-publish-dark.png) | [05-publish-light.png](screenshots/05-publish-light.png) |
| Settings | [06-settings-dark.png](screenshots/06-settings-dark.png) | [06-settings-light.png](screenshots/06-settings-light.png) |
| Discover Mobile (390px) | [07-discover-mobile.png](screenshots/07-discover-mobile.png) | — |

## Reproducing

```sh
# 1. Start local relay + dev server
node server/relay/dist/index.js --port=7777 --host=127.0.0.1 --data=.tmp/relay-events.json &
pnpm --filter ./apps/web dev &

# 2. Seed sample events & run verification
node .tmp/verify/v2-verify.mjs
```
