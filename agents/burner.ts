/**
 * burner.ts — VoidKey Burner Agent
 *
 * Stage 5 of the disposal pipeline (after Reporter).
 * Burns a fixed amount of VOID SPL token supply from a treasury wallet
 * as a deflationary mechanic — one wallet killed = X VOID tokens burned.
 *
 * Required env vars:
 *   VOID_TOKEN_MINT         Base58 mint address of the VOID token
 *   VOID_BURN_AUTHORITY     Path to keypair JSON that holds + can burn VOID
 *   VOID_BURN_PER_DISPOSAL  Raw token amount to burn (including decimals), default: 1000000
 *   VOID_BURN_DECIMALS      Token decimal places, default: 6
 */

import { Connection, Keypair, PublicKey, clusterApiUrl } from '@solana/web3.js';
import {
  getAssociatedTokenAddressSync,
  burnChecked,
  getAccount,
} from '@solana/spl-token';
import { readFileSync } from 'fs';
import { DisposalJob } from '../swarm/types';
import * as store from '../swarm/job-store';

const VOID_TOKEN_MINT        = process.env.VOID_TOKEN_MINT        || '';
const VOID_BURN_AUTHORITY    = process.env.VOID_BURN_AUTHORITY    || '';
const VOID_BURN_PER_DISPOSAL = parseInt(process.env.VOID_BURN_PER_DISPOSAL || '1000000', 10);
const VOID_BURN_DECIMALS     = parseInt(process.env.VOID_BURN_DECIMALS     || '6',       10);

export async function runBurner(job: DisposalJob): Promise<void> {
  if (!VOID_TOKEN_MINT || !VOID_BURN_AUTHORITY) {
    store.appendEvent(job.id, 'burner', 'warn',
      'VOID_TOKEN_MINT or VOID_BURN_AUTHORITY not set — skipping burn');
    if (job.result) {
      job.result.voidBurnTxSig   = null;
      job.result.voidBurnAmount  = null;
      job.result.voidBurnError   = 'burn env not configured';
    }
    return;
  }

  const rpc = job.request.rpcUrl || process.env.RPC_ENDPOINT || clusterApiUrl('devnet');

  store.appendEvent(job.id, 'burner', 'info',
    `Burning ${VOID_BURN_PER_DISPOSAL.toLocaleString()} VOID tokens (deflationary mechanic)`);

  if (job.request.dryRun) {
    store.appendEvent(job.id, 'burner', 'info',
      `[DRY] Would burn ${VOID_BURN_PER_DISPOSAL.toLocaleString()} VOID — skipping (dry-run mode)`);
    if (job.result) {
      job.result.voidBurnTxSig   = null;
      job.result.voidBurnAmount  = VOID_BURN_PER_DISPOSAL;
      job.result.voidBurnError   = null;
    }
    return;
  }

  try {
    const conn = new Connection(rpc, 'confirmed');

    // Load burn authority keypair
    const kpRaw = JSON.parse(readFileSync(VOID_BURN_AUTHORITY, 'utf-8'));
    const burnAuthority = Keypair.fromSecretKey(Uint8Array.from(kpRaw));

    const mintPubkey = new PublicKey(VOID_TOKEN_MINT);
    const ata        = getAssociatedTokenAddressSync(mintPubkey, burnAuthority.publicKey);

    // Check balance before burn
    const acct    = await getAccount(conn, ata);
    const balance = Number(acct.amount);
    if (balance < VOID_BURN_PER_DISPOSAL) {
      const msg = `Insufficient VOID balance: have ${balance}, need ${VOID_BURN_PER_DISPOSAL}`;
      store.appendEvent(job.id, 'burner', 'warn', msg);
      if (job.result) job.result.voidBurnError = msg;
      return;
    }

    // Execute on-chain burn
    const sig = await burnChecked(
      conn,
      burnAuthority,          // payer + signer
      ata,                    // source token account
      mintPubkey,             // mint
      burnAuthority,          // owner
      BigInt(VOID_BURN_PER_DISPOSAL),
      VOID_BURN_DECIMALS,
    );

    store.appendEvent(job.id, 'burner', 'success',
      `🔥 Burned ${VOID_BURN_PER_DISPOSAL.toLocaleString()} VOID — tx: ${sig.slice(0, 16)}…`);

    if (job.result) {
      job.result.voidBurnTxSig  = sig;
      job.result.voidBurnAmount = VOID_BURN_PER_DISPOSAL;
      job.result.voidBurnError  = null;
    }

  } catch (e: any) {
    const msg = `Burn failed: ${e.message}`;
    store.appendEvent(job.id, 'burner', 'error', msg);
    if (job.result) {
      job.result.voidBurnTxSig  = null;
      job.result.voidBurnAmount = null;
      job.result.voidBurnError  = msg;
    }
    // Non-fatal — do not re-throw; job still marked complete
  }
}
