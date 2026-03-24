# 🗑 VoidKey — Solana Compromised Wallet Disposal System

> **Hackathon project** — PocketChange Protocol, March 2026

When a Solana wallet is compromised by malicious activity, every second counts. VoidKey is a single-command CLI that **fully decommissions** the wallet: drains all assets, closes every token account to reclaim rent, optionally burns remaining SOL dust to a provably unspendable address, and writes a signed **on-chain disposal certificate** — permanent cryptographic proof the wallet was intentionally killed.

---

## 🚀 Quick Start

```bash
# Install dependencies
npm install

# Preview what would happen (no txs submitted)
npx ts-node src/index.ts \
  --from ./hacked_wallet.json \
  --to <YOUR_SAFE_WALLET_PUBKEY> \
  --dry-run

# Execute disposal (devnet by default)
npx ts-node src/index.ts \
  --from ./hacked_wallet.json \
  --to <YOUR_SAFE_WALLET_PUBKEY>

# Execute with SOL dust burn (1nc1nerator address)
npx ts-node src/index.ts \
  --from ./hacked_wallet.json \
  --to <YOUR_SAFE_WALLET_PUBKEY> \
  --burn-dust

# Execute on mainnet (5-second safety abort window)
npx ts-node src/index.ts \
  --from ./hacked_wallet.json \
  --to <YOUR_SAFE_WALLET_PUBKEY> \
  --burn-dust \
  --rpc https://mainnet.helius-rpc.com/?api-key=YOUR_KEY
```

---

## ⚙️ What It Does

```
[Compromised Wallet]
       │
  Step 1: DISCOVER  ─── scan SOL balance, all SPL token accounts, NFTs
       │
  Step 2: DRAIN     ─── transfer all token balances → safe wallet
       │
  Step 3: CLOSE     ─── close every ATA → reclaim ~0.002 SOL rent each
       │
  Step 4: BURN/DRAIN ── send remaining SOL dust to burn address or safe wallet
       │
  Step 5: CERTIFY   ─── on-chain Memo: "VOIDKEY | DISPOSED | <pubkey> | <ts>"
       │
  Step 6: RECEIPT   ─── save disposal_receipt_<ts>.json locally
       │
[Wallet is Dead ✓]
```

---

## 📋 Output

### Console
```
▶ DISCOVER — scanning ABC123…ef45
  ℹ SOL balance: 1.234560 SOL
  ℹ  0x1a2b… | 🪙  1000 tokens | mint: DEF456… | rent: 0.002039 SOL
  ✓ Found 5 token accounts (1 NFTs) | Rent recoverable: 0.010195 SOL

▶ DRAIN — transferring 4 token balances → safe wallet
  ✓ Drained 1000 tokens (DEF456…)

▶ CLOSE — closing 5 token accounts (batch size: 6)
  ✓ Closed 5 accounts | recovered 0.010195 SOL

▶ DRAIN SOL — sending remaining balance (dust → burn addr)
  ✓ 🔥 Burned 1.239755 SOL → 1nc1nerator…

▶ CERTIFY — writing on-chain disposal certificate
  ✓ Certificate committed: 4xKj9mLpQr8...
  ℹ Explorer: https://solscan.io/tx/4xKj9mLpQr8...

╔═══════════════════ VOIDKEY DISPOSAL RECEIPT ════════════════════╗
║  Wallet        : ABCdef...
║  Accounts Closed: 5
║  Rent Recovered: 0.010195 SOL
║  SOL Drained   : 0.000000 SOL → safe wallet
║  Dust Burned   : YES (1.239755 SOL → 1nc1nerator…)
║  Certificate   : 4xKj9mLpQr8...
╚══════════════════════════════════════════════════════════════════╝
```

### disposal_receipt.json
```json
{
  "version": "1.0.0",
  "disposedWallet": "...",
  "safeWallet": "...",
  "timestamp": "2026-03-23T18:32:00.000Z",
  "cluster": "mainnet-beta",
  "dryRun": false,
  "assetsFound": 5,
  "tokenAccountsClosed": 5,
  "nftsMoved": 1,
  "solBalanceBefore": 1.23456,
  "solRecoveredFromRent": 0.010195,
  "solDrained": 0.0,
  "dustBurned": true,
  "dustBurnedSol": 1.239755,
  "certificateTxSig": "4xKj9mLpQr8...",
  "explorerUrl": "https://solscan.io/tx/4xKj9mLpQr8..."
}
```

---

## 🔒 Security Notes

- **Private key never logged or written to disk** — loaded once into memory, used, discarded
- **Mainnet has a 5-second abort window** — gives you time to Ctrl+C if needed
- **`--dry-run` always safe** — shows exactly what would happen before committing
- **Batch closes** — up to 6 token accounts per tx to minimize the time the compromised key is active

---

## 🌐 Environment

```env
# Optional — override default RPC (devnet)
RPC_ENDPOINT=https://mainnet.helius-rpc.com/?api-key=YOUR_KEY
```

---

## 🏆 Hackathon Context

Built for the PocketChange Protocol ecosystem. Addresses a real gap in the Solana tooling landscape — no single-command, auditable wallet disposal tool existed. Inspired by Sol Incinerator but designed for emergency response: speed, safety, and verifiable proof over convenience UI.
