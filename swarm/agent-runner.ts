/**
 * agent-runner.ts — VoidKey Pipeline Orchestrator
 *
 * Runs Scout → Executor → Auditor → Reporter in sequence for a single job.
 * Each stage updates job state via job-store. Errors are caught per-stage
 * so a partial failure is recorded and the job is marked failed gracefully.
 */

import { DisposalJob } from './types';
import * as store       from './job-store';
import { runScout }     from '../agents/scout';
import { runExecutor }  from '../agents/executor';
import { runAuditor }   from '../agents/auditor';
import { runReporter }  from '../agents/reporter';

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
    store.failJob(job.id, `auditor failed: ${e.message}`);
    return;
  }

  // ── Stage 4: Reporter ───────────────────────────────────────────────────────
  try {
    store.appendEvent(job.id, 'reporter', 'info', 'Generating final report');
    await runReporter(job);
  } catch (e: any) {
    // Reporter failure is non-fatal — job still succeeded
    store.appendEvent(job.id, 'reporter', 'warn', `Reporter failed (non-fatal): ${e.message}`);
  }

  store.completeJob(job.id);
}
