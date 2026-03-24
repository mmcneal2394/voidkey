/**
 * index.ts — VoidKey entry point
 *
 * Modes:
 *   --swarm            Start the agent swarm REST API (default port 4747)
 *   --from / --to      One-shot CLI disposal (legacy mode)
 *
 * Swarm mode:
 *   npx ts-node src/index.ts --swarm
 *   npx ts-node src/index.ts --swarm --port 8080
 *
 * One-shot CLI mode:
 *   npx ts-node src/index.ts --from ./compromised.json --to <SAFE_PUBKEY>
 *   npx ts-node src/index.ts --from ./compromised.json --to <SAFE_PUBKEY> --dry-run
 *   npx ts-node src/index.ts --from ./compromised.json --to <SAFE_PUBKEY> --burn-dust
 */

import dotenv from 'dotenv';
dotenv.config();

import { PublicKey } from '@solana/web3.js';

const args = process.argv.slice(2);

function getArg(flag: string): string | null {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
}
function hasFlag(flag: string): boolean { return args.includes(flag); }

// ── Mode: Swarm (REST API) ────────────────────────────────────────────────────
if (hasFlag('--swarm')) {
  const port = parseInt(getArg('--port') ?? process.env.PORT ?? '4747', 10);
  const { startApiServer } = require('../swarm/api');
  startApiServer(port);

// ── Mode: One-shot CLI disposal ───────────────────────────────────────────────
} else {
  const fromPath  = getArg('--from');
  const toAddress = getArg('--to');
  const rpc       = getArg('--rpc') ?? (process.env.RPC_ENDPOINT || 'https://api.devnet.solana.com');
  const dryRun    = hasFlag('--dry-run');
  const burnDust  = hasFlag('--burn-dust');
  const isMainnet = rpc.includes('mainnet');
  const cluster   = isMainnet ? 'mainnet-beta' : 'devnet';

  if (!fromPath || !toAddress) {
    console.error(`
╔══════════════════════════════════════════════════════════════════╗
║               🗑  VOIDKEY — Wallet Disposal CLI                  ║
╠══════════════════════════════════════════════════════════════════╣
║  SWARM MODE  (multi-wallet, REST API)                            ║
║    npx ts-node src/index.ts --swarm [--port 4747]               ║
║                                                                  ║
║  ONE-SHOT MODE  (single wallet, CLI)                             ║
║    npx ts-node src/index.ts --from <keypair.json> --to <pubkey> ║
║    --dry-run       Simulate only — no txs submitted              ║
║    --burn-dust     Burn residual SOL to 1nc1nerator address      ║
║    --rpc  <url>    Custom RPC endpoint (default: devnet)         ║
╚══════════════════════════════════════════════════════════════════╝
`);
    process.exit(1);
  }

  try { new PublicKey(toAddress); }
  catch { console.error(`✗ Invalid --to address: "${toAddress}"`); process.exit(1); }

  (async () => {
    if (isMainnet && !dryRun) {
      console.log('\n⚠️  WARNING: Real transactions on MAINNET in 5 seconds... (Ctrl+C to abort)\n');
      await new Promise(r => setTimeout(r, 5000));
    }
    try {
      const { runDisposal } = await import('./dispose');
      await runDisposal({ rpc, fromPath, toAddress, burnDust, dryRun, cluster });
    } catch (e: any) {
      console.error(`\n✗ Fatal disposal error: ${e.message}`);
      process.exit(1);
    }
  })();
}
