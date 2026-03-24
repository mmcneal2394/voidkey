/**
 * certificate.ts — VoidKey on-chain Disposal Certificate
 *
 * Writes a signed memo to Solana via the Memo program:
 *   "VOIDKEY | DISPOSED | <pubkey> | <timestamp> | assets:<N> | sol_recovered:<X>"
 *
 * The transaction is signed by the compromised key → permanent on-chain proof
 * that the owner intentionally decommissioned this wallet.
 */

import {
  Connection, Keypair, PublicKey,
  Transaction, sendAndConfirmTransaction,
  TransactionInstruction,
} from '@solana/web3.js';
import { log, shortKey } from './utils';

// Solana Memo Program ID (v1 — no signer required)
const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');

export interface CertificateResult {
  signature: string;
  memo:      string;
  explorerUrl: string;
}

/**
 * Build and submit the on-chain disposal certificate memo.
 */
export async function writeCertificate(
  conn:           Connection,
  compromisedKey: Keypair,
  assetsClosed:   number,
  solRecoveredLamports: number,
  cluster:        'mainnet-beta' | 'devnet' = 'mainnet-beta',
): Promise<CertificateResult> {
  log('step', 'CERTIFY — writing on-chain disposal certificate');

  const pubkey    = compromisedKey.publicKey.toBase58();
  const timestamp = new Date().toISOString();
  const solAmt    = (solRecoveredLamports / 1e9).toFixed(6);

  const memo = [
    'VOIDKEY',
    'DISPOSED',
    pubkey,
    timestamp,
    `assets_closed:${assetsClosed}`,
    `sol_recovered:${solAmt}`,
  ].join(' | ');

  log('info', `Certificate memo (${memo.length} bytes): ${memo.slice(0, 80)}…`);

  const memoIx = new TransactionInstruction({
    programId: MEMO_PROGRAM_ID,
    keys: [
      { pubkey: compromisedKey.publicKey, isSigner: true, isWritable: false },
    ],
    data: Buffer.from(memo, 'utf-8'),
  });

  const tx = new Transaction().add(memoIx);

  const sig = await sendAndConfirmTransaction(conn, tx, [compromisedKey], {
    commitment: 'confirmed',
  });

  const explorerBase = cluster === 'devnet'
    ? 'https://solscan.io/tx'
    : 'https://solscan.io/tx';
  const clusterSuffix = cluster === 'devnet' ? '?cluster=devnet' : '';
  const explorerUrl = `${explorerBase}/${sig}${clusterSuffix}`;

  log('success', `Certificate committed: ${sig.slice(0, 16)}…`);
  log('info',    `Explorer: ${explorerUrl}`);

  return { signature: sig, memo, explorerUrl };
}
