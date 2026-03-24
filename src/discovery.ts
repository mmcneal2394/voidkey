/**
 * discovery.ts — VoidKey asset scanner
 * Discovers all SOL, SPL token accounts, and NFTs owned by a wallet.
 */

import {
  Connection, PublicKey, LAMPORTS_PER_SOL,
} from '@solana/web3.js';
import { TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { log, shortKey } from './utils';

export interface TokenAccountInfo {
  ata:         PublicKey;   // token account address
  mint:        PublicKey;   // token mint
  amount:      bigint;      // raw token balance
  uiAmount:    number;      // human-readable (decimal adjusted)
  decimals:    number;
  isNFT:       boolean;     // supply=1, decimals=0
  rentLamports: number;     // SOL recoverable by closing
}

export interface AssetManifest {
  solBalance:    number;        // lamports
  tokenAccounts: TokenAccountInfo[];
  nftCount:      number;
  totalRentRecoverable: number; // lamports (sum of token account rents)
}

const APPROX_TOKEN_ACCOUNT_RENT = 2_039_280; // lamports (~0.00204 SOL)

/**
 * Scan the compromised wallet and return a full asset manifest.
 */
export async function discoverAssets(
  conn: Connection,
  wallet: PublicKey,
): Promise<AssetManifest> {
  log('step', `DISCOVER — scanning ${shortKey(wallet)}`);

  // SOL balance
  const solBalance = await conn.getBalance(wallet);
  log('info', `SOL balance: ${(solBalance / LAMPORTS_PER_SOL).toFixed(6)} SOL`);

  // All SPL token accounts
  const resp = await conn.getParsedTokenAccountsByOwner(
    wallet,
    { programId: TOKEN_PROGRAM_ID },
  );

  const tokenAccounts: TokenAccountInfo[] = [];

  for (const { pubkey, account } of resp.value) {
    const parsed  = account.data.parsed.info;
    const amount  = BigInt(parsed.tokenAmount.amount);
    const decimals = parsed.tokenAmount.decimals as number;
    const uiAmount = parsed.tokenAmount.uiAmount as number ?? 0;
    const mint    = new PublicKey(parsed.mint);

    // NFT detection: zero decimals + supply context (amount ≤ 1 typically)
    const isNFT = decimals === 0 && uiAmount <= 1;

    // Rent is the full 2_039_280L unless the account has extra lamports (rare)
    const rentLamports = account.lamports;

    tokenAccounts.push({
      ata: pubkey,
      mint,
      amount,
      uiAmount,
      decimals,
      isNFT,
      rentLamports,
    });

    const label = isNFT ? '🖼 NFT' : `🪙  ${uiAmount.toLocaleString()} tokens`;
    log('info', `  ${shortKey(pubkey)} | ${label} | mint: ${shortKey(mint)} | rent: ${(rentLamports / LAMPORTS_PER_SOL).toFixed(6)} SOL`);
  }

  const nftCount = tokenAccounts.filter(t => t.isNFT).length;
  const totalRentRecoverable = tokenAccounts.reduce((s, t) => s + t.rentLamports, 0);

  log('success', `Found ${tokenAccounts.length} token accounts (${nftCount} NFTs) | Rent recoverable: ${(totalRentRecoverable / LAMPORTS_PER_SOL).toFixed(6)} SOL`);

  return { solBalance, tokenAccounts, nftCount, totalRentRecoverable };
}
