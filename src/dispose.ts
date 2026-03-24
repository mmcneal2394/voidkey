/**
 * dispose.ts — VoidKey Core Disposal Pipeline
 * ─────────────────────────────────────────────────────────────────────────────
 * Orchestrates 6 steps to fully decommission a compromised Solana wallet:
 *   1. DISCOVER  — scan all assets
 *   2. DRAIN     — transfer all SPL token balances to safe wallet
 *   3. CLOSE     — close every token account, reclaim rent SOL
 *   4. BURN      — send remaining SOL dust to burn address (opt-in)
 *   5. CERTIFY   — write signed on-chain disposal memo
 *   6. RECEIPT   — save local disposal_receipt.json
 */

import {
  Connection, Keypair, PublicKey,
  Transaction, SystemProgram,
  sendAndConfirmTransaction, LAMPORTS_PER_SOL,
} from '@solana/web3.js';
import {
  createTransferCheckedInstruction,
  createCloseAccountInstruction,
  getAssociatedTokenAddress,
  createAssociatedTokenAccountInstruction,
  TOKEN_PROGRAM_ID,
} from '@solana/spl-token';
import { discoverAssets, TokenAccountInfo } from './discovery';
import { writeCertificate }                 from './certificate';
import { writeReceipt, printReceipt, DisposalReceipt } from './receipt';
import {
  log, shortKey, lamportsToSol,
  BURN_ADDRESS, BURN_MIN_LAMPORTS, GAS_RESERVE_LAMPORTS,
} from './utils';

export interface DisposeOptions {
  rpc:       string;
  fromPath:  string;        // keypair file path (compromised wallet)
  toAddress: string;        // safe destination pubkey (string)
  burnDust:  boolean;       // if true, send residual SOL to burn address
  dryRun:    boolean;       // if true, simulate only — no txs
  cluster:   'mainnet-beta' | 'devnet';
}

const CLOSE_BATCH = 6; // close this many token accounts per tx

// ── Step 2: Drain SPL token balances to safe wallet ──────────────────────────
async function drainTokens(
  conn:           Connection,
  from:           Keypair,
  safeWallet:     PublicKey,
  accounts:       TokenAccountInfo[],
  dryRun:         boolean,
): Promise<number> {
  const nonEmpty = accounts.filter(a => a.amount > 0n);
  if (!nonEmpty.length) { log('info', 'No non-zero SPL balances to drain'); return 0; }

  log('step', `DRAIN — transferring ${nonEmpty.length} token balances → ${shortKey(safeWallet)}`);
  let drained = 0;

  for (const acct of nonEmpty) {
    const label = acct.isNFT
      ? `NFT ${shortKey(acct.mint)}`
      : `${acct.uiAmount} tokens (${shortKey(acct.mint)})`;

    if (dryRun) {
      log('info', `[DRY] Would drain ${label}`);
      drained++;
      continue;
    }

    try {
      // Ensure destination ATA exists
      const destAta = await getAssociatedTokenAddress(acct.mint, safeWallet);
      const destInfo = await conn.getAccountInfo(destAta);

      const tx = new Transaction();
      if (!destInfo) {
        tx.add(createAssociatedTokenAccountInstruction(
          from.publicKey, destAta, safeWallet, acct.mint,
        ));
      }

      tx.add(createTransferCheckedInstruction(
        acct.ata, acct.mint, destAta, from.publicKey,
        acct.amount, acct.decimals,
      ));

      await sendAndConfirmTransaction(conn, tx, [from], { commitment: 'confirmed' });
      log('success', `Drained ${label}`);
      drained++;
    } catch (e: any) {
      log('warn', `Drain failed for ${shortKey(acct.mint)}: ${e.message}`);
    }
  }
  return drained;
}

// ── Step 3: Close all token accounts, reclaim rent ────────────────────────────
async function closeAccounts(
  conn:       Connection,
  from:       Keypair,
  accounts:   TokenAccountInfo[],
  dryRun:     boolean,
): Promise<{ closed: number; rentRecovered: number }> {
  log('step', `CLOSE — closing ${accounts.length} token accounts (batch size: ${CLOSE_BATCH})`);
  let closed = 0;
  let rentRecovered = 0;

  // Batch up to CLOSE_BATCH closes per tx to stay under tx size limit
  for (let i = 0; i < accounts.length; i += CLOSE_BATCH) {
    const batch = accounts.slice(i, i + CLOSE_BATCH);

    if (dryRun) {
      const batchRent = batch.reduce((s, a) => s + a.rentLamports, 0);
      log('info', `[DRY] Would close ${batch.length} accounts, recover ${lamportsToSol(batchRent)} SOL`);
      closed += batch.length;
      rentRecovered += batchRent;
      continue;
    }

    try {
      const tx = new Transaction();
      for (const acct of batch) {
        tx.add(createCloseAccountInstruction(
          acct.ata,           // account to close
          from.publicKey,     // rent destination (back to compromised wallet for now)
          from.publicKey,     // owner
        ));
      }
      await sendAndConfirmTransaction(conn, tx, [from], { commitment: 'confirmed' });
      const batchRent = batch.reduce((s, a) => s + a.rentLamports, 0);
      closed += batch.length;
      rentRecovered += batchRent;
      log('success', `Closed ${batch.length} accounts | recovered ${lamportsToSol(batchRent)} SOL`);
    } catch (e: any) {
      log('warn', `Batch close failed: ${e.message}`);
    }
  }

  log('success', `Total: ${closed} accounts closed | ${lamportsToSol(rentRecovered)} SOL recovered from rent`);
  return { closed, rentRecovered };
}

// ── Step 4: Final SOL drain / dust burn ───────────────────────────────────────
async function drainSol(
  conn:       Connection,
  from:       Keypair,
  safeWallet: PublicKey,
  burnDust:   boolean,
  dryRun:     boolean,
): Promise<{ drained: number; burned: number }> {
  log('step', `DRAIN SOL — sending remaining balance ${burnDust ? '(dust → burn addr)' : '→ safe wallet'}`);

  const balance = await conn.getBalance(from.publicKey);
  // Reserve lamports for the final tx fee
  const fee = 5_000;
  const toSend = balance - fee;

  if (toSend <= 0) {
    log('warn', 'Insufficient SOL for final drain (balance too low for tx fee)');
    return { drained: 0, burned: 0 };
  }

  if (dryRun) {
    log('info', `[DRY] Would send ${lamportsToSol(toSend)} SOL → ${burnDust ? '🔥 burn address' : shortKey(safeWallet)}`);
    return { drained: burnDust ? 0 : toSend, burned: burnDust ? toSend : 0 };
  }

  const destination = burnDust ? BURN_ADDRESS : safeWallet;
  const tx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: from.publicKey,
      toPubkey:   destination,
      lamports:   toSend,
    }),
  );

  await sendAndConfirmTransaction(conn, tx, [from], { commitment: 'confirmed' });

  if (burnDust) {
    log('success', `🔥 Burned ${lamportsToSol(toSend)} SOL → ${BURN_ADDRESS.toBase58().slice(0, 12)}…`);
    return { drained: 0, burned: toSend };
  } else {
    log('success', `Drained ${lamportsToSol(toSend)} SOL → safe wallet`);
    return { drained: toSend, burned: 0 };
  }
}

// ── Main orchestrator ─────────────────────────────────────────────────────────
export async function runDisposal(opts: DisposeOptions): Promise<void> {
  const { loadKeypair, makeConnection } = await import('./utils');

  const conn       = makeConnection(opts.rpc);
  const from       = loadKeypair(opts.fromPath);
  const safeWallet = new PublicKey(opts.toAddress);

  console.log('\n╔══════════════════════════════════════════════════════════════════╗');
  console.log('║          🗑  VOIDKEY — SOLANA WALLET DISPOSAL SYSTEM            ║');
  console.log(`║  Compromised : ${from.publicKey.toBase58()}  ║`);
  console.log(`║  Safe Wallet : ${safeWallet.toBase58().padEnd(44)}  ║`);
  console.log(`║  Cluster     : ${opts.cluster.padEnd(12)} | Burn dust: ${opts.burnDust ? 'YES' : 'NO '} | Dry-run: ${opts.dryRun ? 'YES' : 'NO '}  ║`);
  console.log('╚══════════════════════════════════════════════════════════════════╝\n');

  if (opts.dryRun) {
    log('warn', 'DRY RUN MODE — no transactions will be submitted');
  }

  const errors: string[] = [];

  // ── Step 1: Discover ────────────────────────────────────────────────────────
  const manifest = await discoverAssets(conn, from.publicKey);

  // ── Step 2: Drain SPL tokens ────────────────────────────────────────────────
  const tokensDrained = await drainTokens(
    conn, from, safeWallet, manifest.tokenAccounts, opts.dryRun,
  );

  // ── Step 3: Close all token accounts ───────────────────────────────────────
  const { closed, rentRecovered } = await closeAccounts(
    conn, from, manifest.tokenAccounts, opts.dryRun,
  );

  // ── Step 4: Drain/burn remaining SOL ───────────────────────────────────────
  const { drained: solDrained, burned: dustBurned } = await drainSol(
    conn, from, safeWallet, opts.burnDust, opts.dryRun,
  );

  // ── Step 5: On-chain certificate ────────────────────────────────────────────
  let certSig: string | null = null;
  let explorerUrl: string | null = null;

  if (!opts.dryRun) {
    try {
      // Check if wallet has enough for the memo tx fee
      const remaining = await conn.getBalance(from.publicKey);
      if (remaining >= 5_000) {
        const cert = await writeCertificate(
          conn, from, closed,
          rentRecovered + solDrained,
          opts.cluster,
        );
        certSig     = cert.signature;
        explorerUrl = cert.explorerUrl;
      } else {
        log('warn', 'Insufficient balance for certificate tx — skipping');
      }
    } catch (e: any) {
      log('warn', `Certificate failed: ${e.message}`);
      errors.push(`certificate: ${e.message}`);
    }
  } else {
    log('info', '[DRY] Would submit on-chain disposal certificate memo');
  }

  // ── Step 6: Write receipt ───────────────────────────────────────────────────
  const receipt: DisposalReceipt = {
    version:             '1.0.0',
    disposedWallet:      from.publicKey.toBase58(),
    safeWallet:          safeWallet.toBase58(),
    timestamp:           new Date().toISOString(),
    cluster:             opts.cluster,
    dryRun:              opts.dryRun,
    assetsFound:         manifest.tokenAccounts.length,
    tokenAccountsClosed: closed,
    nftsMoved:           manifest.tokenAccounts.filter(a => a.isNFT).length,
    solBalanceBefore:    manifest.solBalance / LAMPORTS_PER_SOL,
    solRecoveredFromRent: rentRecovered / LAMPORTS_PER_SOL,
    solDrained:          solDrained / LAMPORTS_PER_SOL,
    dustBurned:          dustBurned > 0,
    dustBurnedSol:       dustBurned / LAMPORTS_PER_SOL,
    certificateTxSig:    certSig,
    explorerUrl,
    errors,
  };

  printReceipt(receipt);
  writeReceipt(receipt, '.');

  if (!opts.dryRun) {
    log('success', `Wallet ${from.publicKey.toBase58().slice(0, 8)}… has been disposed. 🗑`);
  } else {
    log('warn', 'Dry-run complete. Re-run without --dry-run to execute disposal.');
  }
}
