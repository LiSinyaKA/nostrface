# Multi-stage minimal NostrFace CLI + Cross-Seeder container (`ghcr.io/nostrface/nf`)
# Usage:
#   docker run -d --name nostrface-seeder \
#     -p 51413:51413/tcp -p 51413:51413/udp \
#     -v ~/.cache/huggingface:/models/hf:ro \
#     -v ~/.ollama/models:/models/ollama:ro \
#     ghcr.io/nostrface/nf

FROM node:22-bookworm-slim AS builder
WORKDIR /build

RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/* \
    && corepack enable && corepack prepare pnpm@10 --activate

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY server/relay/package.json server/relay/
COPY apps/cli/package.json apps/cli/

RUN pnpm install --frozen-lockfile --filter @nostrface/core --filter @nostrface/relay --filter @nostrface/cli

COPY packages/core packages/core
COPY server/relay server/relay
COPY apps/cli apps/cli

RUN pnpm --filter @nostrface/core --filter @nostrface/relay --filter @nostrface/cli build

# Build clean production node_modules (including native utp-native / node-datachannel)
FROM node:22-bookworm-slim AS prod-deps
WORKDIR /opt/nostrface

RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/* \
    && corepack enable && corepack prepare pnpm@10 --activate

COPY --from=builder /build/package.json /build/pnpm-workspace.yaml /build/pnpm-lock.yaml ./
COPY --from=builder /build/packages/core/package.json packages/core/
COPY --from=builder /build/packages/core/dist packages/core/dist
COPY --from=builder /build/server/relay/package.json server/relay/
COPY --from=builder /build/server/relay/dist server/relay/dist
COPY --from=builder /build/apps/cli/package.json apps/cli/
COPY --from=builder /build/apps/cli/dist apps/cli/dist

RUN pnpm install --prod --frozen-lockfile --filter @nostrface/core --filter @nostrface/relay --filter @nostrface/cli \
    && pnpm -r rebuild || true

# Clean runtime stage — zero compiler toolchain, minimal attack surface
FROM node:22-bookworm-slim AS runtime
WORKDIR /opt/nostrface

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY --from=prod-deps /opt/nostrface /opt/nostrface

RUN chmod +x /opt/nostrface/apps/cli/dist/cli.js /opt/nostrface/server/relay/dist/index.js \
    && ln -sf /opt/nostrface/apps/cli/dist/cli.js /usr/local/bin/nf \
    && ln -sf /opt/nostrface/server/relay/dist/index.js /usr/local/bin/nf-relay \
    && mkdir -p /data /models /home/node/.local/share/nostrface \
    && chown -R node:node /data /home/node/.local

USER node
ENV HOME=/home/node
ENV NF_RELAYS=wss://relay.nostrface.co,wss://relay2.nostrface.co

EXPOSE 51413/tcp 51413/udp

ENTRYPOINT ["nf"]
CMD ["cross-seed", "--dir", "/models", "--daemon", "--upload-limit", "5M", "--bt-port", "51413"]
