# 🗑 VoidKey — Solana Wallet Disposal Agent Swarm

> **Autonomous AI agent swarm** that discovers, drains, closes, burns, and certifies compromised Solana wallets on-demand.

---

## ⚡ What's New: Agent Swarm Mode

VoidKey is now deployable as a **persistent REST API** powered by an autonomous multi-agent pipeline. Submit a wallet for disposal via HTTP and get a real-time job status, disposal receipt, and on-chain certificate — all orchestrated by AI agents running in parallel.

```
POST /dispose  →  [Scout] → [Executor] → [Auditor] → [Reporter]
                    scan      drain+       certify     notify
                    wallet    close+burn   receipt     webhook
```

---

## 🚀 Quick Start

### Swarm Mode (REST API — recommended)

```bash
# Install dependencies
npm install

# Copy and configure environment
cp .env.example .env
# Edit .env: set RPC_ENDPOINT, PORT, optional WEBHOOK_URL

# Start the swarm
npm run swarm:start

# Submit a wallet for disposal
curl -X POST http://localhost:4747/dispose \
  -H "Content-Type: application/json" \
  -d '{
    "wallet":       "COMPROMISED_WALLET_PUBKEY",
    "toAddress":    "YOUR_SAFE_WALLET_PUBKEY",
    "keypairPath":  "./compromised_keypair.json",
    "dryRun":       true,
    "burnDust":     false
  }'

# Poll job status
curl http://localhost:4747/jobs/<jobId>

# List all jobs
curl http://localhost:4747/jobs

# Health check
curl http://localhost:4747/health
```

### One-Shot CLI Mode (legacy)

```bash
# Dry run
npm run dispose -- --from ./compromised.json --to <SAFE_PUBKEY> --dry-run

# Live execution (devnet)
npm run dispose -- --from ./compromised.json --to <SAFE_PUBKEY>

# Live execution with SOL burn (mainnet)
npm run dispose -- --from ./compromised.json --to <SAFE_PUBKEY> \
  --burn-dust --rpc https://mainnet.helius-rpc.com/?api-key=YOUR_KEY
```

### Docker

```bash
# Build
docker build -t voidkey .

# Run swarm (receipts persisted to volume)
docker run -d \
  -p 4747:4747 \
  -e RPC_ENDPOINT=https://api.devnet.solana.com \
  -e WEBHOOK_URL=https://discord.com/api/webhooks/... \
  -v $(pwd)/receipts:/app/receipts \
  voidkey
```

---

## 🤖 Agent Swarm Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                      VoidKey Swarm                               │
│                                                                 │
│  POST /dispose ──► [Coordinator] ──► Job Queue (MAX_PARALLEL=5)│
│                          │                                      │
│               ┌──────────┼──────────┐                          │
│               ▼          ▼          ▼                          │
│           [Scout]   [Executor]  [Auditor]   (per-job pipeline) │
│            scan      drain+       verify                        │
│            wallet    close+       + cert                        │
│                      burn          + receipt                    │
│               └──────────┼──────────┘                          │
│                          ▼                                      │
│                     [Reporter]                                  │
│                     console +                                   │
│                     webhook                                     │
│                                                                 │
│  GET /jobs        — list all jobs                               │
│  GET /jobs/:id    — job status, manifest, result, events        │
│  GET /health      — uptime, job counts                          │
└─────────────────────────────────────────────────────────────────┘
```

### Agent Roles

| Agent | Role | Does |
|-------|------|------|
| **Scout** | Discovery | Scans wallet for SOL, SPL tokens, NFTs |
| **Executor** | Disposal | Drains tokens, closes accounts, burns/drains SOL |
| **Auditor** | Verification | Writes on-chain certificate, saves receipt JSON |
| **Reporter** | Notification | Console summary + optional Discord/Slack webhook |

---

## 🌐 REST API Reference

### `POST /dispose`

Submit a wallet for disposal.

```json
{
  "wallet":       "BASE58_PUBKEY",          // compromised wallet
  "toAddress":    "BASE58_PUBKEY",          // safe destination wallet
  "keypairPath":  "./keypair.json",         // path to compromised keypair
  "keypairBytes": [1, 2, 3, ...],          // OR raw keypair bytes
  "rpcUrl":       "https://...",           // optional, overrides RPC_ENDPOINT
  "dryRun":       true,                    // optional, default false
  "burnDust":     false,                   // optional, default false
  "webhookUrl":   "https://discord.com/..." // optional per-job override
}
```

**Response `202`:**
```json
{
  "jobId":   "uuid",
  "status":  "queued",
  "wallet":  "ABC123...",
  "dryRun":  true,
  "message": "Job queued. Poll GET /jobs/<jobId> for status."
}
```

### `GET /jobs`
List all disposal jobs sorted by recency.

### `GET /jobs/:id`
Full job detail: status, manifest, result, all agent events.

### `GET /health`
```json
{
  "status":  "ok",
  "version": "1.0.0",
  "jobs":    { "queued": 0, "running": 2, "complete": 14, "failed": 0, "total": 16 },
  "uptime":  3600
}
```

---

## 📋 Job Lifecycle

```
queued → scouting → executing → auditing → complete
                                         → failed
```

Each stage is handled by a dedicated agent. Failures are isolated — a failed stage marks the job `failed` without crashing other jobs.

---

## 📁 Project Structure

```
C:\voidkey\
  src/
    index.ts        — CLI entry (+--swarm flag)
    dispose.ts      — one-shot disposal pipeline (legacy CLI)
    discovery.ts    — asset scanner
    certificate.ts  — on-chain memo certificate
    receipt.ts      — receipt formatter
    utils.ts        — helpers, constants, logging
  swarm/
    types.ts        — shared interfaces
    job-store.ts    — in-memory + JSON job registry
    coordinator.ts  — job queue + concurrency control
    agent-runner.ts — pipeline: scout→executor→auditor→reporter
    api.ts          — Express REST API
  agents/
    scout.ts        — discovery agent
    executor.ts     — disposal pipeline agent
    auditor.ts      — certificate + receipt agent
    reporter.ts     — summary + webhook agent
  receipts/         — auto-created, disposal receipts written here
  subagents.yaml    — agent role definitions (antigravity-swarm)
  swarm-config.yaml — swarm presets
  Dockerfile        — containerized deployment
  .env.example      — environment variable reference
```

---

## 🔒 Security Notes

- **Private key never logged or persisted** — loaded into memory for the job, discarded after
- **Mainnet has a 5-second abort** on CLI mode
- **`dryRun: true` always safe** — simulates all steps, zero txs submitted
- **Batch closes (6/tx)** — minimizes the window the compromised key is active
- **Per-job isolation** — one wallet failure doesn't affect others in the swarm

---

## 🌐 Environment

```env
RPC_ENDPOINT=https://api.devnet.solana.com  # Solana RPC (devnet default)
PORT=4747                                    # REST API port
MAX_PARALLEL=5                               # Max concurrent disposal jobs
WEBHOOK_URL=                                 # Discord/Slack webhook (optional)
```
