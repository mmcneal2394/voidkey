/**
 * devnet-test.mjs — VoidKey Swarm Devnet E2E Test
 *
 * Run:
 *   node devnet-test.mjs
 *
 * This script:
 *   1. Generates a fresh devnet keypair
 *   2. Airdrops 1 SOL to it
 *   3. Submits a dry-run disposal job to the swarm at :4747
 *   4. Polls until complete and prints the result
 *   5. (Optional) Runs a live disposal — uncomment to enable
 */

import { Keypair, Connection, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js';
import { readFileSync } from 'fs';
import { writeFileSync } from 'fs';

const SWARM_URL  = 'http://localhost:4747';
const RPC_URL    = 'https://api.devnet.solana.com';
const SAFE_WALLET = 'BurnAddressForTestingPurposesOnlyDevnetSafe11'; // replace with your devnet safe wallet

// ── Step 1: Generate test wallet ──────────────────────────────────────────────
console.log('\n🔑 Generating fresh devnet test wallet...');
const testWallet = Keypair.generate();
const conn       = new Connection(RPC_URL, 'confirmed');

console.log(`   Public key : ${testWallet.publicKey.toBase58()}`);
writeFileSync('./test-wallet.json', JSON.stringify(Array.from(testWallet.secretKey)));
console.log('   Keypair saved → ./test-wallet.json');

// ── Step 2: Airdrop ───────────────────────────────────────────────────────────
console.log('\n💧 Requesting airdrop of 1 SOL (devnet)...');
try {
  const sig = await conn.requestAirdrop(testWallet.publicKey, LAMPORTS_PER_SOL);
  await conn.confirmTransaction(sig, 'confirmed');
  const bal = await conn.getBalance(testWallet.publicKey);
  console.log(`   ✅ Airdrop confirmed — balance: ${(bal / LAMPORTS_PER_SOL).toFixed(6)} SOL`);
} catch (e) {
  console.error(`   ⚠️  Airdrop failed (devnet may be rate-limited): ${e.message}`);
  console.error('   Continuing with zero balance — dry-run will still work.');
}

// ── Step 3: Check swarm health ────────────────────────────────────────────────
console.log('\n🏥 Checking VoidKey swarm health...');
try {
  const health = await fetch(`${SWARM_URL}/health`).then(r => r.json());
  console.log(`   Status  : ${health.status}`);
  console.log(`   Version : ${health.version}`);
  console.log(`   Jobs    : ${JSON.stringify(health.jobs)}`);
  console.log(`   Uptime  : ${health.uptime}s`);
} catch (e) {
  console.error(`\n❌ Swarm unreachable at ${SWARM_URL}`);
  console.error('   Start the swarm first: npm run swarm:start (from C:\\voidkey)');
  process.exit(1);
}

// ── Step 4: Submit DRY-RUN disposal ──────────────────────────────────────────
console.log('\n🚀 Submitting DRY-RUN disposal job...');
let jobId;
try {
  // Use a known devnet wallet as "safe" destination  
  const safeWallet = 'DYw8jCTfwHNRJhhmFcbXvVDTqWMEVFBX6ZKUmG5CNSKH'; // devnet faucet address
  
  const res = await fetch(`${SWARM_URL}/dispose`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      wallet:      testWallet.publicKey.toBase58(),
      toAddress:   safeWallet,
      keypairPath: './test-wallet.json',
      dryRun:      true,
      burnDust:    false,
      rpcUrl:      RPC_URL,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  jobId = data.jobId;
  console.log(`   ✅ Job submitted — ID: ${jobId}`);
} catch (e) {
  console.error(`   ❌ Failed to submit job: ${e.message}`);
  process.exit(1);
}

// ── Step 5: Poll until complete ───────────────────────────────────────────────
console.log('\n⏳ Polling job status...');
let job;
let attempts = 0;
const MAX_ATTEMPTS = 60; // 60s timeout
while (attempts < MAX_ATTEMPTS) {
  await new Promise(r => setTimeout(r, 1000));
  attempts++;

  const pollRes = await fetch(`${SWARM_URL}/jobs/${jobId}`);
  const pollText = await pollRes.text();
  job = JSON.parse(pollText);
  const done = job.status === 'complete' || job.status === 'failed';

  process.stdout.write(`\r   [${attempts}s] Status: ${job.status.padEnd(10)}`);

  if (done) {
    process.stdout.write('\n');
    break;
  }
}

// ── Step 6: Print result ──────────────────────────────────────────────────────
console.log('\n📋 DISPOSAL RESULT:');
console.log('═'.repeat(60));
console.log(`  Job ID       : ${job.id}`);
console.log(`  Status       : ${job.status}`);
console.log(`  Wallet       : ${job.request.wallet}`);
console.log(`  Dry Run      : ${job.request.dryRun}`);
if (job.manifest) {
  console.log(`  SOL Balance  : ${(job.manifest.solBalance / 1e9).toFixed(6)} SOL`);
  console.log(`  Token Accts  : ${job.manifest.tokenAccountCount}`);
  console.log(`  NFTs         : ${job.manifest.nftCount}`);
}
if (job.result) {
  console.log(`  Accts Closed : ${job.result.accountsClosed}`);
  console.log(`  Rent Recov.  : ${job.result.rentRecoveredSol.toFixed(6)} SOL`);
  console.log(`  Certificate  : ${job.result.certificateTxSig ?? 'N/A (dry-run)'}`);
}
if (job.error) {
  console.log(`  ❌ Error     : ${job.error}`);
}
console.log('\n  Agent Events:');
(job.events || []).forEach(ev => {
  const icon = { info: 'ℹ', success: '✅', warn: '⚠️', error: '❌' }[ev.level] || 'ℹ';
  console.log(`   [${ev.role.padEnd(8)}] ${icon} ${ev.message}`);
});
console.log('═'.repeat(60));

if (job.status === 'complete') {
  console.log('\n✅ DRY-RUN DISPOSAL TEST PASSED\n');
} else {
  console.log(`\n❌ Test ended with status: ${job.status}\n`);
  process.exit(1);
}
