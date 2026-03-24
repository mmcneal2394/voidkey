/**
 * reporter.ts — VoidKey Reporter Agent
 *
 * Formats final disposal summary to console and optionally POSTs to a webhook
 * (Discord/Slack) when WEBHOOK_URL is set.
 */

import https from 'https';
import http  from 'http';
import { DisposalJob }  from '../swarm/types';
import * as store       from '../swarm/job-store';

export async function runReporter(job: DisposalJob): Promise<void> {
  const refreshed = store.getJob(job.id)!;
  const r = refreshed.result;

  // ── Console report ───────────────────────────────────────────────────────────
  console.log('\n' + '═'.repeat(68));
  console.log('  🗑  VOIDKEY DISPOSAL COMPLETE');
  console.log('═'.repeat(68));
  console.log(`  Job ID         : ${refreshed.id}`);
  console.log(`  Wallet         : ${refreshed.request.wallet}`);
  console.log(`  Safe Wallet    : ${refreshed.request.toAddress}`);
  console.log(`  Dry Run        : ${refreshed.request.dryRun ? 'YES' : 'NO'}`);
  if (r) {
    console.log(`  Tokens Drained : ${r.tokensDrained}`);
    console.log(`  Accts Closed   : ${r.accountsClosed}`);
    console.log(`  Rent Recovered : ${r.rentRecoveredSol.toFixed(6)} SOL`);
    console.log(`  SOL Drained    : ${r.solDrainedSol.toFixed(6)} SOL`);
    console.log(`  Dust Burned    : ${r.dustBurnedSol > 0 ? `YES (${r.dustBurnedSol.toFixed(6)} SOL)` : 'NO'}`);
    console.log(`  Certificate    : ${r.certificateTxSig ?? 'N/A'}`);
    if (r.explorerUrl) console.log(`  Explorer       : ${r.explorerUrl}`);
    if (r.receiptPath) console.log(`  Receipt        : ${r.receiptPath}`);
  }
  console.log('═'.repeat(68) + '\n');

  store.appendEvent(job.id, 'reporter', 'success', 'Report generated');

  // ── Webhook notification ─────────────────────────────────────────────────────
  const webhookUrl = refreshed.request.webhookUrl ?? process.env.WEBHOOK_URL;
  if (webhookUrl) {
    await postWebhook(webhookUrl, refreshed);
    store.appendEvent(job.id, 'reporter', 'success', `Webhook posted to ${webhookUrl}`);
  }
}

async function postWebhook(url: string, job: DisposalJob): Promise<void> {
  const r = job.result;
  const payload = JSON.stringify({
    content: null,
    embeds: [{
      title: '🗑 VoidKey — Wallet Disposed',
      color: job.status === 'complete' ? 0x00ff88 : 0xff4444,
      fields: [
        { name: 'Job ID',         value: job.id,                                 inline: false },
        { name: 'Wallet',         value: `\`${job.request.wallet}\``,            inline: false },
        { name: 'Status',         value: job.status.toUpperCase(),               inline: true  },
        { name: 'Dry Run',        value: job.request.dryRun ? 'YES' : 'NO',      inline: true  },
        { name: 'Accts Closed',   value: `${r?.accountsClosed ?? 0}`,           inline: true  },
        { name: 'Rent Recovered', value: `${r?.rentRecoveredSol.toFixed(4) ?? 0} SOL`, inline: true },
        { name: 'Certificate',    value: r?.certificateTxSig ? `[\`${r.certificateTxSig.slice(0, 12)}…\`](${r.explorerUrl})` : 'N/A', inline: false },
      ],
      timestamp: new Date().toISOString(),
    }],
  });

  return new Promise((resolve, reject) => {
    const mod    = url.startsWith('https') ? https : http;
    const parsed = new URL(url);
    const req    = mod.request({
      hostname: parsed.hostname,
      path:     parsed.pathname + parsed.search,
      method:   'POST',
      headers:  { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
    }, (res) => {
      res.resume();
      res.on('end', resolve);
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}
