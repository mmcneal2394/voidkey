/**
 * api.ts — VoidKey Swarm REST API
 *
 * Endpoints:
 *   POST /dispose          — submit a wallet for disposal
 *   GET  /jobs             — list all jobs (most recent first)
 *   GET  /jobs/:id         — full job detail + receipt
 *   GET  /health           — liveness check, job counts
 */

import express, { Request, Response } from 'express';
import cors                           from 'cors';
import { coordinator }                from './coordinator';
import * as store                     from './job-store';
import { DisposalRequest }            from './types';

const app = express();

// Allow any origin in development — lock down in production via CORS_ORIGIN env
const allowedOrigin = process.env.CORS_ORIGIN || '*';
app.use(cors({ origin: allowedOrigin }));
app.use(express.json({ limit: '1mb' }));

// ── POST /dispose ─────────────────────────────────────────────────────────────
app.post('/dispose', (req: Request, res: Response) => {
  const body = req.body as Partial<DisposalRequest>;

  // Validate required fields
  if (!body.wallet || typeof body.wallet !== 'string') {
    return res.status(400).json({ error: 'Missing required field: wallet (Base58 pubkey)' });
  }
  if (!body.toAddress || typeof body.toAddress !== 'string') {
    return res.status(400).json({ error: 'Missing required field: toAddress (Base58 pubkey)' });
  }
  if (!body.keypairBytes && !body.keypairPath) {
    return res.status(400).json({ error: 'Must supply either keypairBytes (number[]) or keypairPath (string)' });
  }

  const request: DisposalRequest = {
    wallet:       body.wallet,
    toAddress:    body.toAddress,
    keypairBytes: body.keypairBytes,
    keypairPath:  body.keypairPath,
    rpcUrl:       body.rpcUrl,
    burnDust:     body.burnDust  ?? false,
    dryRun:       body.dryRun   ?? false,
    webhookUrl:   body.webhookUrl,
  };

  const job = coordinator.submit(request);

  return res.status(202).json({
    jobId:  job.id,
    status: job.status,
    wallet: job.request.wallet,
    dryRun: job.request.dryRun,
    message: `Job ${job.id} queued. Poll GET /jobs/${job.id} for status.`,
  });
});

// ── GET /jobs ─────────────────────────────────────────────────────────────────
app.get('/jobs', (_req: Request, res: Response) => {
  const jobs = store.listJobs().map(j => ({
    id:        j.id,
    status:    j.status,
    wallet:    j.request.wallet,
    dryRun:    j.request.dryRun,
    createdAt: j.createdAt,
    updatedAt: j.updatedAt,
    error:     j.error,
    result:    j.result ? {
      accountsClosed:    j.result.accountsClosed,
      rentRecoveredSol:  j.result.rentRecoveredSol,
      certificateTxSig:  j.result.certificateTxSig,
    } : null,
  }));
  return res.json({ count: jobs.length, jobs });
});

// ── GET /jobs/:id ─────────────────────────────────────────────────────────────
// Strip private __* properties (Connection, Keypair objects) attached by executor
// to avoid circular JSON serialization errors
function sanitizeJob(job: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(job)) {
    if (!k.startsWith('__')) clean[k] = v;
  }
  return clean;
}

app.get('/jobs/:id', (req: Request, res: Response) => {
  const jobId = String(req.params.id);
  const job   = store.getJob(jobId);
  if (!job) return res.status(404).json({ error: `Job ${jobId} not found` });
  return res.json(sanitizeJob(job as unknown as Record<string, unknown>));
});

// ── GET /health ───────────────────────────────────────────────────────────────
const startTime = Date.now();
app.get('/health', (_req: Request, res: Response) => {
  const counts = store.getJobCounts();
  return res.json({
    status:  'ok',
    version: require('../package.json').version,
    jobs:    counts,
    uptime:  Math.floor((Date.now() - startTime) / 1000),
  });
});

// ── Start server ──────────────────────────────────────────────────────────────
export function startApiServer(port: number = 4747): void {
  app.listen(port, () => {
    console.log('\n╔══════════════════════════════════════════════════════════╗');
    console.log('║      🗑  VOIDKEY AGENT SWARM — REST API ONLINE           ║');
    console.log(`║  Listening on http://localhost:${port}                       ║`);
    console.log('║                                                          ║');
    console.log('║  POST /dispose  — submit wallet for disposal             ║');
    console.log('║  GET  /jobs     — list all jobs                          ║');
    console.log('║  GET  /jobs/:id — job status + receipt                   ║');
    console.log('║  GET  /health   — health check                           ║');
    console.log('╚══════════════════════════════════════════════════════════╝\n');
  });
}
