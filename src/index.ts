/**
 * index.ts — VoidKey CLI entry point
 *
 * Usage:
 *   npx ts-node src/index.ts --from ./compromised.json --to <SAFE_PUBKEY>
 *   npx ts-node src/index.ts --from ./compromised.json --to <SAFE_PUBKEY> --dry-run
 *   npx ts-node src/index.ts --from ./compromised.json --to <SAFE_PUBKEY> --burn-dust
 *   npx ts-node src/index.ts --from ./compromised.json --to <SAFE_PUBKEY> --burn-dust --rpc https://api.mainnet-beta.solana.com
 */

import dotenv from 'dotenv';
dotenv.config();

import { PublicKey } from '@solana/web3.js';
import { runDisposal } from './dispose';

// ── Parse CLI args ────────────────────────────────────────────────────────────
const args = process.argv.slice(2);

function getArg(flag: string): string | null {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
}

function hasFlag(flag: string): boolean {
  return args.includes(flag);
}

// ── Validate inputs ───────────────────────────────────────────────────────────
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
║  USAGE                                                           ║
║    npx ts-node src/index.ts --from <keypair.json> --to <pubkey> ║
║                                                                  ║
║  FLAGS                                                           ║
║    --from <path>   Path to compromised wallet keypair JSON       ║
║    --to   <pubkey> Safe destination wallet public key            ║
║    --dry-run       Simulate only — no txs submitted              ║
║    --burn-dust     Burn residual SOL to 1nc1nerator address      ║
║    --rpc  <url>    Custom RPC endpoint (default: devnet)         ║
║                                                                  ║
║  EXAMPLE                                                         ║
║    npx ts-node src/index.ts \\                                   ║
║      --from ./hacked_wallet.json \\                              ║
║      --to 9vXs...AbCd \\                                         ║
║      --burn-dust --dry-run                                       ║
╚══════════════════════════════════════════════════════════════════╝
`);
  process.exit(1);
}

// Validate safe wallet pubkey
try {
  new PublicKey(toAddress);
} catch {
  console.error(`✗ Invalid --to address: "${toAddress}"`);
  process.exit(1);
}

// ── Run disposal ──────────────────────────────────────────────────────────────
(async () => {
  if (isMainnet && !dryRun) {
    console.log('\n⚠️  WARNING: This will execute REAL transactions on MAINNET.');
    console.log('   To preview first, add --dry-run to your command.');
    console.log('   Continuing in 5 seconds... (Ctrl+C to abort)\n');
    await new Promise(r => setTimeout(r, 5000));
  }

  try {
    await runDisposal({ rpc, fromPath, toAddress, burnDust, dryRun, cluster });
  } catch (e: any) {
    console.error(`\n✗ Fatal disposal error: ${e.message}`);
    process.exit(1);
  }
})();
