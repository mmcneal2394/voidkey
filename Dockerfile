# ── Stage 1: Build ────────────────────────────────────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src/       ./src/
COPY swarm/     ./swarm/
COPY agents/    ./agents/

RUN npx tsc --outDir dist

# ── Stage 2: Runtime ──────────────────────────────────────────────────────────
FROM node:20-alpine AS runtime

LABEL org.opencontainers.image.title="VoidKey Agent Swarm"
LABEL org.opencontainers.image.description="Autonomous AI swarm for Solana compromised wallet disposal"

WORKDIR /app

# Production deps only
COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist

# Receipts volume (persisted disposal records)
RUN mkdir -p /app/receipts
VOLUME ["/app/receipts"]

EXPOSE 4747

ENV PORT=4747
ENV MAX_PARALLEL=5
ENV RPC_ENDPOINT=https://api.devnet.solana.com

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:4747/health || exit 1

CMD ["node", "dist/src/index.js", "--swarm"]
