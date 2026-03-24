/**
 * utils.ts — VoidKey shared helpers
 * Keypair loading, RPC connection, logging, constants.
 * SECURITY: Private key bytes are never logged or written to disk.
 */

import { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } from '@solana/web3.js';
import * as fs from 'fs';

// ── Constants ─────────────────────────────────────────────────────────────────
/** Sol Incinerator burn address — provably unspendable, no private key exists */
export const BURN_ADDRESS = new PublicKey('1nc1nerator11111111111111111111111111111111');

/** Minimum rent-exempt balance to keep burn address alive (lamports) */
export const BURN_MIN_LAMPORTS = 890_880;

/** Gas reserve to keep in compromised wallet for tx fees during disposal */
export const GAS_RESERVE_LAMPORTS = 50_000;

/** Default RPC endpoint (devnet for safety unless overridden) */
export const DEFAULT_RPC =
  process.env.RPC_ENDPOINT || 'https://api.devnet.solana.com';

// ── Logging ───────────────────────────────────────────────────────────────────
export type LogLevel = 'info' | 'warn' | 'error' | 'success' | 'step';

const COLORS: Record<LogLevel, string> = {
  info:    '\x1b[37m',   // white
  warn:    '\x1b[33m',   // yellow
  error:   '\x1b[31m',   // red
  success: '\x1b[32m',   // green
  step:    '\x1b[36m',   // cyan
};
const RESET = '\x1b[0m';

export function log(level: LogLevel, msg: string): void {
  const prefix: Record<LogLevel, string> = {
    info:    '  ℹ',
    warn:    '  ⚠',
    error:   '  ✗',
    success: '  ✓',
    step:    '\n▶',
  };
  console.log(`${COLORS[level]}${prefix[level]} ${msg}${RESET}`);
}

// ── Keypair loader ────────────────────────────────────────────────────────────
/**
 * Load a Keypair from a JSON file containing a raw byte array.
 * File is read once, bytes used in-memory, path not echoed.
 */
export function loadKeypair(filePath: string): Keypair {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Keypair file not found: ${filePath}`);
  }
  let raw: number[];
  try {
    raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    throw new Error(`Could not parse keypair file (expected JSON byte array): ${filePath}`);
  }
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

// ── RPC connection ────────────────────────────────────────────────────────────
export function makeConnection(rpc: string = DEFAULT_RPC): Connection {
  return new Connection(rpc, { commitment: 'confirmed' });
}

// ── Format helpers ────────────────────────────────────────────────────────────
export function lamportsToSol(lamports: number): string {
  return (lamports / LAMPORTS_PER_SOL).toFixed(6);
}

export function shortKey(pk: PublicKey): string {
  const s = pk.toBase58();
  return `${s.slice(0, 6)}…${s.slice(-4)}`;
}
