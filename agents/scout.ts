/**
 * scout.ts — VoidKey Scout Agent
 *
 * Runs DISCOVER step: scans the compromised wallet for all SOL, SPL tokens,
 * and NFTs, then populates job.manifest in the job store.
 */

import { Connection, PublicKey } from '@solana/web3.js';
import { discoverAssets }        from '../src/discovery';
import * as store                from '../swarm/job-store';
import { DisposalJob }           from '../swarm/types';
import { makeConnection }        from '../src/utils';

export async function runScout(job: DisposalJob): Promise<void> {
  const { request } = job;
  const rpc = request.rpcUrl ?? process.env.RPC_ENDPOINT ?? 'https://api.devnet.solana.com';

  let conn: Connection;
  try {
    conn = makeConnection(rpc);
  } catch (e: any) {
    throw new Error(`Scout: cannot create connection — ${e.message}`);
  }

  let wallet: PublicKey;
  try {
    wallet = new PublicKey(request.wallet);
  } catch {
    throw new Error(`Scout: invalid wallet address "${request.wallet}"`);
  }

  store.appendEvent(job.id, 'scout', 'info', `Scanning wallet ${request.wallet.slice(0, 8)}… on ${rpc.includes('mainnet') ? 'mainnet' : 'devnet'}`);

  const manifest = await discoverAssets(conn, wallet);

  store.setManifest(job.id, {
    solBalance:           manifest.solBalance,
    tokenAccountCount:    manifest.tokenAccounts.length,
    nftCount:             manifest.nftCount,
    totalRentRecoverable: manifest.totalRentRecoverable,
  });

  store.appendEvent(
    job.id, 'scout', 'success',
    `Found ${manifest.tokenAccounts.length} token accounts (${manifest.nftCount} NFTs) | SOL: ${(manifest.solBalance / 1e9).toFixed(6)} | Rent recoverable: ${(manifest.totalRentRecoverable / 1e9).toFixed(6)} SOL`,
  );

  // Attach full manifest to job object for executor to consume
  (job as any).__fullManifest = manifest;
}
