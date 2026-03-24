/**
 * agent-runner.ts — VoidKey Pipeline Orchestrator
 *
 * Scout → Executor → Auditor → Reporter → Burner
 * Each stage updates job state via job-store.
 * Errors are caught per-stage; later stages (Reporter, Burner) are non-fatal.
 */

import { DisposalJob } from './types';
import * as store       from './job-store';
import { runScout }     from '../agents/scout';
import { runExecutor }  from '../agents/executor';
import { runAuditor }   from '../agents/auditor';
import { runReporter }  from '../agents/reporter';
import { runBurner }    from '../agents/burner';

export async function runAgentPipeline(job: DisposalJob): Promise<void> {
  // ── Stage 1: Scout ──────────────────────────────────────────────────────────
  try {
    store.updateJobStatus(job.id, 'scouting');
    store.appendEvent(job.id, 'scout', 'info', 'Starting asset discovery');
    await runScout(job);
  } catch (e: any) {
    store.failJob(job.id, `scout failed: ${e.message}`);
    return;
  }

  // ── Stage 2: Executor ───────────────────────────────────────────────────────
  try {
    store.updateJobStatus(job.id, 'executing');
    store.appendEvent(job.id, 'executor', 'info', 'Starting disposal pipeline');
    await runExecutor(job);
  } catch (e: any) {
    store.failJob(job.id, `executor failed: ${e.message}`);
    return;
  }

  // ── Stage 3: Auditor ────────────────────────────────────────────────────────
  try {
    store.updateJobStatus(job.id, 'auditing');
    store.appendEvent(job.id, 'auditor', 'info', 'Verifying certificate and writing receipt');
    await runAuditor(job);
  } catch (e: any) {
    cleanPrivateProps(job);
    store.failJob(job.id, `auditor failed: ${e.message}`);
    return;
  }

  // Clean up Connection/Keypair objects BEFORE serializing or completing the job
  cleanPrivateProps(job);

  // ── Stage 4: Reporter (non-fatal) ────────────────────────────────────────────
  try {
    store.appendEvent(job.id, 'reporter', 'info', 'Generating final report');
    await runReporter(job);
  } catch (e: any) {
    store.appendEvent(job.id, 'reporter', 'warn', `Reporter failed (non-fatal): ${e.message}`);
  }

  // ── Stage 5: Burner — VOID deflationary burn (non-fatal) ─────────────────────
  store.updateJobStatus(job.id, 'burning');
  store.appendEvent(job.id, 'burner', 'info', 'Initiating VOID token burn');
  try {
    await runBurner(job);
  } catch (e: any) {
    store.appendEvent(job.id, 'burner', 'warn', `VOID burn failed (non-fatal): ${e.message}`);
  }

  store.completeJob(job.id);
}

/** Remove private properties stored on job for inter-agent passing (avoid circular JSON) */
function cleanPrivateProps(job: DisposalJob): void {
  const j = job as unknown as Record<string, unknown>;
  for (const key of Object.keys(j)) {
    if (key.startsWith('__')) delete j[key];
  }
}

