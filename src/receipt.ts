/**
 * receipt.ts — VoidKey local disposal receipt writer
 * Saves a JSON record of every disposal run for audit purposes.
 */

import * as fs   from 'fs';
import * as path from 'path';
import { log }   from './utils';

export interface DisposalReceipt {
  version:              string;
  disposedWallet:       string;
  safeWallet:           string;
  timestamp:            string;
  cluster:              string;
  dryRun:               boolean;
  assetsFound:          number;
  tokenAccountsClosed:  number;
  nftsMoved:            number;
  solBalanceBefore:     number;   // SOL
  solRecoveredFromRent: number;   // SOL
  solDrained:           number;   // SOL sent to safe wallet
  dustBurned:           boolean;
  dustBurnedSol:        number;
  certificateTxSig:     string | null;
  explorerUrl:          string | null;
  errors:               string[];
}

export function writeReceipt(receipt: DisposalReceipt, outputDir: string = '.'): string {
  const filename = `disposal_receipt_${Date.now()}.json`;
  const filepath = path.resolve(outputDir, filename);

  try {
    fs.writeFileSync(filepath, JSON.stringify(receipt, null, 2), 'utf-8');
    log('success', `Receipt saved → ${filepath}`);
  } catch (e: any) {
    log('warn', `Could not write receipt: ${e.message}`);
  }

  return filepath;
}

export function printReceipt(r: DisposalReceipt): void {
  console.log('\n╔═══════════════════ VOIDKEY DISPOSAL RECEIPT ════════════════════╗');
  console.log(`║  Wallet        : ${r.disposedWallet}`);
  console.log(`║  Safe Target   : ${r.safeWallet}`);
  console.log(`║  Timestamp     : ${r.timestamp}`);
  console.log(`║  Cluster       : ${r.cluster}${r.dryRun ? ' [DRY RUN — no txs sent]' : ''}`);
  console.log(`║  ─────────────────────────────────────────────────────────────────`);
  console.log(`║  Assets Found  : ${r.assetsFound} token accounts (${r.nftsMoved} NFTs)`);
  console.log(`║  Accounts Closed: ${r.tokenAccountsClosed}`);
  console.log(`║  SOL Before    : ${r.solBalanceBefore.toFixed(6)} SOL`);
  console.log(`║  Rent Recovered: ${r.solRecoveredFromRent.toFixed(6)} SOL`);
  console.log(`║  SOL Drained   : ${r.solDrained.toFixed(6)} SOL → safe wallet`);
  console.log(`║  Dust Burned   : ${r.dustBurned ? `YES (${r.dustBurnedSol.toFixed(6)} SOL → 1nc1nerator…)` : 'NO (sent to safe wallet)'}`);
  if (r.certificateTxSig) {
    console.log(`║  Certificate   : ${r.certificateTxSig.slice(0, 24)}…`);
    console.log(`║  Explorer      : ${r.explorerUrl}`);
  }
  if (r.errors.length) {
    console.log(`║  ⚠ Errors     : ${r.errors.join(', ')}`);
  }
  console.log('╚══════════════════════════════════════════════════════════════════╝\n');
}
