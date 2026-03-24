/**
 * auditor.ts — VoidKey Auditor Agent
 *
 * Verifies disposal completion by:
 *   1. Writing the on-chain disposal certificate (Memo tx)
 *   2. Confirming the certificate tx via RPC
 *   3. Writing the final disposal_receipt_<jobId>.json
 */

import path              from 'path';
import fs                from 'fs';
import { LAMPORTS_PER_SOL } from '@solana/web3.js';
import { writeCertificate } from '../src/certificate';
import * as store           from '../swarm/job-store';
import { DisposalJob }      from '../swarm/types';

const RECEIPTS_DIR = path.join(process.cwd(), 'receipts');

export async function runAuditor(job: DisposalJob): Promise<void> {
  const conn      = (job as any).__conn;
  const from      = (job as any).__from;
  const closed    = (job as any).__closed    ?? 0;
  const recovered = (job as any).__recovered ?? 0;
  const cluster   = (job as any).__cluster   ?? 'devnet';
  const current   = store.getJob(job.id);
  const dryRun    = job.request.dryRun ?? false;

  let certSig:    string | null = null;
  let explorerUrl: string | null = null;

  // ── On-chain certificate ──────────────────────────────────────────────────
  if (!dryRun && conn && from) {
    try {
      const remaining = await conn.getBalance(from.publicKey);
      if (remaining >= 5_000) {
        const cert  = await writeCertificate(conn, from, closed, recovered, cluster);
        certSig     = cert.signature;
        explorerUrl = cert.explorerUrl;
        store.appendEvent(job.id, 'auditor', 'success', `Certificate committed: ${certSig!.slice(0, 16)}…`);
        store.appendEvent(job.id, 'auditor', 'info', `Explorer: ${explorerUrl}`);
      } else {
        store.appendEvent(job.id, 'auditor', 'warn', 'Insufficient balance for certificate tx — skipping');
      }
    } catch (e: any) {
      store.appendEvent(job.id, 'auditor', 'warn', `Certificate failed (non-fatal): ${e.message}`);
    }
  } else if (dryRun) {
    store.appendEvent(job.id, 'auditor', 'info', '[DRY] Would submit on-chain disposal certificate memo');
  }

  // ── Update result with certificate ────────────────────────────────────────
  const existing = current?.result;
  const receiptPath = path.join(RECEIPTS_DIR, `${job.id}.json`);

  store.setResult(job.id, {
    tokensDrained:     existing?.tokensDrained     ?? 0,
    accountsClosed:    existing?.accountsClosed     ?? 0,
    rentRecoveredSol:  existing?.rentRecoveredSol   ?? 0,
    solDrainedSol:     existing?.solDrainedSol      ?? 0,
    dustBurnedSol:     existing?.dustBurnedSol      ?? 0,
    certificateTxSig:  certSig,
    explorerUrl,
    receiptPath,
    voidBurnTxSig:     existing?.voidBurnTxSig      ?? null,
    voidBurnAmount:    existing?.voidBurnAmount      ?? null,
    voidBurnError:     existing?.voidBurnError       ?? null,
  });

  // ── Write full receipt JSON ───────────────────────────────────────────────
  const finalJob = store.getJob(job.id)!;
  const receipt  = {
    version:             '2.0.0',
    jobId:               job.id,
    disposedWallet:      job.request.wallet,
    safeWallet:          job.request.toAddress,
    timestamp:           new Date().toISOString(),
    cluster,
    dryRun,
    assetsFound:         finalJob.manifest?.tokenAccountCount ?? 0,
    tokenAccountsClosed: finalJob.result?.accountsClosed      ?? 0,
    nftsMoved:           finalJob.manifest?.nftCount           ?? 0,
    solBalanceBefore:    (finalJob.manifest?.solBalance ?? 0)  / LAMPORTS_PER_SOL,
    solRecoveredFromRent: finalJob.result?.rentRecoveredSol    ?? 0,
    solDrained:          finalJob.result?.solDrainedSol        ?? 0,
    dustBurned:          (finalJob.result?.dustBurnedSol ?? 0) > 0,
    dustBurnedSol:       finalJob.result?.dustBurnedSol        ?? 0,
    certificateTxSig:    certSig,
    explorerUrl,
    events:              finalJob.events,
  };

  if (!fs.existsSync(RECEIPTS_DIR)) {
    fs.mkdirSync(RECEIPTS_DIR, { recursive: true });
  }
  fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2), 'utf-8');
  store.appendEvent(job.id, 'auditor', 'success', `Receipt saved → ${receiptPath}`);
}
