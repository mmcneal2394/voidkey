/**
 * job-store.ts — VoidKey Job Registry
 *
 * In-memory job store with JSON persistence to receipts/<jobId>.json.
 * Thread-safe for single-process Node.js (event loop guarantees).
 */

import fs   from 'fs';
import path from 'path';
import { DisposalJob, JobStatus, AgentEvent, AgentRole } from './types';

const RECEIPTS_DIR = path.join(process.cwd(), 'receipts');

// Ensure receipts directory exists
if (!fs.existsSync(RECEIPTS_DIR)) {
  fs.mkdirSync(RECEIPTS_DIR, { recursive: true });
}

const jobs = new Map<string, DisposalJob>();

// ── Public API ────────────────────────────────────────────────────────────────

export function createJob(job: DisposalJob): DisposalJob {
  jobs.set(job.id, job);
  return job;
}

export function getJob(id: string): DisposalJob | undefined {
  return jobs.get(id);
}

export function listJobs(): DisposalJob[] {
  return [...jobs.values()].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function updateJobStatus(id: string, status: JobStatus): void {
  const job = jobs.get(id);
  if (!job) return;
  job.status    = status;
  job.updatedAt = new Date().toISOString();
  jobs.set(id, job);
}

export function appendEvent(id: string, role: AgentRole, level: AgentEvent['level'], message: string): void {
  const job = jobs.get(id);
  if (!job) return;
  job.events.push({ role, level, message, timestamp: new Date().toISOString() });
  job.updatedAt = new Date().toISOString();
  jobs.set(id, job);
}

export function setManifest(id: string, manifest: DisposalJob['manifest']): void {
  const job = jobs.get(id);
  if (!job) return;
  job.manifest  = manifest;
  job.updatedAt = new Date().toISOString();
  jobs.set(id, job);
}

export function setResult(id: string, result: DisposalJob['result']): void {
  const job = jobs.get(id);
  if (!job) return;
  job.result    = result;
  job.updatedAt = new Date().toISOString();
  jobs.set(id, job);
}

export function failJob(id: string, error: string): void {
  const job = jobs.get(id);
  if (!job) return;
  job.status    = 'failed';
  job.error     = error;
  job.updatedAt = new Date().toISOString();
  jobs.set(id, job);
  persistJob(job);
}

export function completeJob(id: string): void {
  const job = jobs.get(id);
  if (!job) return;
  job.status    = 'complete';
  job.updatedAt = new Date().toISOString();
  jobs.set(id, job);
  persistJob(job);
}

// ── Counts ───────────────────────────────────────────────────────────────────

export function getJobCounts() {
  let queued = 0, running = 0, complete = 0, failed = 0;
  for (const j of jobs.values()) {
    if (j.status === 'queued')            queued++;
    else if (j.status === 'complete')     complete++;
    else if (j.status === 'failed')       failed++;
    else                                  running++;
  }
  return { queued, running, complete, failed, total: jobs.size };
}

// ── Persistence ───────────────────────────────────────────────────────────────

function persistJob(job: DisposalJob): void {
  const filePath = path.join(RECEIPTS_DIR, `${job.id}.json`);
  try {
    fs.writeFileSync(filePath, JSON.stringify(job, null, 2), 'utf-8');
  } catch (e: any) {
    console.error(`[job-store] Failed to persist job ${job.id}: ${e.message}`);
  }
}
