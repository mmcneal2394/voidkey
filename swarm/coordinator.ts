/**
 * coordinator.ts — VoidKey Swarm Job Coordinator
 *
 * Manages the job queue. Accepts disposal requests, enforces concurrency
 * limits, and hands jobs off to the agent runner.
 */

import { EventEmitter } from 'events';
import { v4 as uuidv4 }  from 'uuid';
import { DisposalJob, DisposalRequest } from './types';
import * as store from './job-store';
import { runAgentPipeline } from './agent-runner';

const MAX_PARALLEL = parseInt(process.env.MAX_PARALLEL ?? '5', 10);

class Coordinator extends EventEmitter {
  private queue:   DisposalJob[] = [];
  private running: number        = 0;

  /** Submit a new disposal job. Returns the job immediately (status: queued). */
  submit(req: DisposalRequest): DisposalJob {
    const job: DisposalJob = {
      id:        uuidv4(),
      status:    'queued',
      request:   req,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      events:    [],
    };

    store.createJob(job);
    this.queue.push(job);
    console.log(`[coordinator] 📥 Job ${job.id} queued — wallet ${req.wallet.slice(0, 8)}…`);

    this.tick();
    return job;
  }

  /** Try to start queued jobs up to MAX_PARALLEL. */
  private tick(): void {
    while (this.queue.length > 0 && this.running < MAX_PARALLEL) {
      const job = this.queue.shift()!;
      this.running++;
      console.log(`[coordinator] 🚀 Starting job ${job.id} (${this.running}/${MAX_PARALLEL} running)`);

      runAgentPipeline(job)
        .then(() => {
          console.log(`[coordinator] ✅ Job ${job.id} complete`);
        })
        .catch((err: Error) => {
          console.error(`[coordinator] ❌ Job ${job.id} failed: ${err.message}`);
        })
        .finally(() => {
          this.running = Math.max(0, this.running - 1);
          this.tick();  // pull next job from queue
        });
    }
  }

  stats() {
    return store.getJobCounts();
  }
}

// Singleton instance
export const coordinator = new Coordinator();
