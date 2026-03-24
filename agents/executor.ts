/**
 * executor.ts — VoidKey Executor Agent
 *
 * Runs the DRAIN → CLOSE → BURN pipeline for a disposal job.
 * Loads the compromised wallet keypair (from bytes or file), executes
 * all transactions, and writes intermediate progress to the job store.
 */

import {
  Connection, Keypair, PublicKey, Transaction,
  SystemProgram, sendAndConfirmTransaction, LAMPORTS_PER_SOL,
} from '@solana/web3.js';
import {
  createTransferCheckedInstruction,
  createCloseAccountInstruction,
  getAssociatedTokenAddress,
  createAssociatedTokenAccountInstruction,
} from '@solana/spl-token';
import { discoverAssets, TokenAccountInfo } from '../src/discovery';
import { makeConnection, loadKeypair, BURN_ADDRESS } from '../src/utils';
import * as store from '../swarm/job-store';
import { DisposalJob } from '../swarm/types';

const CLOSE_BATCH = 6;

// ── Keypair resolution ────────────────────────────────────────────────────────

function resolveKeypair(job: DisposalJob): Keypair {
  const { keypairBytes, keypairPath } = job.request;
  if (keypairBytes && keypairBytes.length > 0) {
    return Keypair.fromSecretKey(Uint8Array.from(keypairBytes));
  }
  if (keypairPath) {
    return loadKeypair(keypairPath);
  }
  throw new Error('Executor: no keypair provided — supply keypairBytes or keypairPath');
}

// ── Step 2: Drain SPL tokens ──────────────────────────────────────────────────

async function drainTokens(
  conn: Connection, from: Keypair, safeWallet: PublicKey,
  accounts: TokenAccountInfo[], dryRun: boolean, jobId: string,
): Promise<number> {
  const nonEmpty = accounts.filter(a => a.amount > 0n);
  if (!nonEmpty.length) {
    store.appendEvent(jobId, 'executor', 'info', 'No non-zero SPL balances to drain');
    return 0;
  }

  let drained = 0;
  for (const acct of nonEmpty) {
    const label = acct.isNFT
      ? `NFT ${acct.mint.toBase58().slice(0, 8)}…`
      : `${acct.uiAmount} tokens (${acct.mint.toBase58().slice(0, 8)}…)`;

    if (dryRun) {
      store.appendEvent(jobId, 'executor', 'info', `[DRY] Would drain ${label}`);
      drained++;
      continue;
    }

    try {
      const destAta  = await getAssociatedTokenAddress(acct.mint, safeWallet);
      const destInfo = await conn.getAccountInfo(destAta);
      const tx       = new Transaction();

      if (!destInfo) {
        tx.add(createAssociatedTokenAccountInstruction(from.publicKey, destAta, safeWallet, acct.mint));
      }
      tx.add(createTransferCheckedInstruction(acct.ata, acct.mint, destAta, from.publicKey, acct.amount, acct.decimals));
      await sendAndConfirmTransaction(conn, tx, [from], { commitment: 'confirmed' });
      store.appendEvent(jobId, 'executor', 'success', `Drained ${label}`);
      drained++;
    } catch (e: any) {
      store.appendEvent(jobId, 'executor', 'warn', `Drain failed for ${acct.mint.toBase58().slice(0, 8)}…: ${e.message}`);
    }
  }
  return drained;
}

// ── Step 3: Close token accounts ─────────────────────────────────────────────

async function closeAccounts(
  conn: Connection, from: Keypair,
  accounts: TokenAccountInfo[], dryRun: boolean, jobId: string,
): Promise<{ closed: number; rentRecovered: number }> {
  let closed = 0, rentRecovered = 0;

  for (let i = 0; i < accounts.length; i += CLOSE_BATCH) {
    const batch = accounts.slice(i, i + CLOSE_BATCH);

    if (dryRun) {
      const batchRent = batch.reduce((s, a) => s + a.rentLamports, 0);
      store.appendEvent(jobId, 'executor', 'info', `[DRY] Would close ${batch.length} accounts, recover ${(batchRent / 1e9).toFixed(6)} SOL`);
      closed       += batch.length;
      rentRecovered += batchRent;
      continue;
    }

    try {
      const tx = new Transaction();
      for (const acct of batch) {
        tx.add(createCloseAccountInstruction(acct.ata, from.publicKey, from.publicKey));
      }
      await sendAndConfirmTransaction(conn, tx, [from], { commitment: 'confirmed' });
      const batchRent = batch.reduce((s, a) => s + a.rentLamports, 0);
      closed       += batch.length;
      rentRecovered += batchRent;
      store.appendEvent(jobId, 'executor', 'success', `Closed ${batch.length} accounts | recovered ${(batchRent / 1e9).toFixed(6)} SOL`);
    } catch (e: any) {
      store.appendEvent(jobId, 'executor', 'warn', `Batch close failed: ${e.message}`);
    }
  }
  return { closed, rentRecovered };
}

// ── Step 4: Drain/burn SOL ───────────────────────────────────────────────────

async function drainSol(
  conn: Connection, from: Keypair, safeWallet: PublicKey,
  burnDust: boolean, dryRun: boolean, jobId: string,
): Promise<{ drained: number; burned: number }> {
  const balance = await conn.getBalance(from.publicKey);
  const fee     = 5_000;
  const toSend  = balance - fee;

  if (toSend <= 0) {
    store.appendEvent(jobId, 'executor', 'warn', 'Insufficient SOL for final drain');
    return { drained: 0, burned: 0 };
  }

  if (dryRun) {
    store.appendEvent(jobId, 'executor', 'info', `[DRY] Would send ${(toSend / 1e9).toFixed(6)} SOL → ${burnDust ? '🔥 burn address' : 'safe wallet'}`);
    return { drained: burnDust ? 0 : toSend, burned: burnDust ? toSend : 0 };
  }

  const destination = burnDust ? BURN_ADDRESS : safeWallet;
  const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: destination, lamports: toSend }));
  await sendAndConfirmTransaction(conn, tx, [from], { commitment: 'confirmed' });

  if (burnDust) {
    store.appendEvent(jobId, 'executor', 'success', `🔥 Burned ${(toSend / 1e9).toFixed(6)} SOL → incinerator`);
    return { drained: 0, burned: toSend };
  } else {
    store.appendEvent(jobId, 'executor', 'success', `Drained ${(toSend / 1e9).toFixed(6)} SOL → safe wallet`);
    return { drained: toSend, burned: 0 };
  }
}

// ── Main executor entry ──────────────────────────────────────────────────────

export async function runExecutor(job: DisposalJob): Promise<void> {
  const { request } = job;
  const rpc        = request.rpcUrl ?? process.env.RPC_ENDPOINT ?? 'https://api.devnet.solana.com';
  const conn       = makeConnection(rpc);
  const from       = resolveKeypair(job);
  const safeWallet = new PublicKey(request.toAddress);
  const dryRun     = request.dryRun ?? false;
  const burnDust   = request.burnDust ?? false;

  store.appendEvent(job.id, 'executor', 'info', `Pipeline: wallet ${from.publicKey.toBase58().slice(0, 8)}… → safe ${request.toAddress.slice(0, 8)}… | dry=${dryRun} burn=${burnDust}`);

  // Re-discover assets fresh (scout may have run earlier)
  const manifest = await discoverAssets(conn, from.publicKey);

  // DRAIN
  const tokensDrained = await drainTokens(conn, from, safeWallet, manifest.tokenAccounts, dryRun, job.id);

  // CLOSE
  const { closed, rentRecovered } = await closeAccounts(conn, from, manifest.tokenAccounts, dryRun, job.id);

  // BURN/DRAIN SOL
  const { drained: solDrained, burned: dustBurned } = await drainSol(conn, from, safeWallet, burnDust, dryRun, job.id);

  // Store partial result (certificate added by auditor)
  store.setResult(job.id, {
    tokensDrained,
    accountsClosed:     closed,
    rentRecoveredSol:   rentRecovered / LAMPORTS_PER_SOL,
    solDrainedSol:      solDrained   / LAMPORTS_PER_SOL,
    dustBurnedSol:      dustBurned   / LAMPORTS_PER_SOL,
    certificateTxSig:   null,
    explorerUrl:        null,
    receiptPath:        null,
    voidBurnTxSig:      null,
    voidBurnAmount:     null,
    voidBurnError:      null,
  });

  // Attach keypair for auditor to write the certificate
  (job as any).__conn   = conn;
  (job as any).__from   = from;
  (job as any).__closed = closed;
  (job as any).__recovered = rentRecovered + solDrained;
  (job as any).__cluster   = rpc.includes('mainnet') ? 'mainnet-beta' : 'devnet';
}
