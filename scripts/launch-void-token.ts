/**
 * launch-void-token.ts — VOID Token Launch Script
 *
 * Launches the VOID deflationary token on BAGS with:
 *   - 0 SOL initial buy (pure protocol launch)
 *   - BAGS 0-fee config (BAGS_CONFIG_TYPE.DEFAULT)
 *   - 1B total supply (BAGS standard)
 *
 * Usage:
 *   npx ts-node scripts/launch-void-token.ts
 *
 * Required env:
 *   BAGS_API_KEY          Your BAGS developer API key
 *   LAUNCH_WALLET_PATH   Path to the launch wallet keypair JSON
 *   RPC_ENDPOINT         Mainnet/devnet RPC URL
 *
 * Output:
 *   VOID_TOKEN_MINT=<mint>   — copy this into your .env
 */

import 'dotenv/config';
import { Connection, Keypair, PublicKey }  from '@solana/web3.js';
import { BagsSDK, BAGS_CONFIG_TYPE }       from '@bagsfm/bags-sdk';
import { readFileSync, writeFileSync }      from 'fs';

// ── Config ───────────────────────────────────────────────────────────────────
const BAGS_API_KEY        = process.env.BAGS_API_KEY        || '';
const LAUNCH_WALLET_PATH  = process.env.LAUNCH_WALLET_PATH  || './launch-wallet.json';
const RPC_ENDPOINT        = process.env.RPC_ENDPOINT        || 'https://api.devnet.solana.com';

if (!BAGS_API_KEY) {
  console.error('❌ BAGS_API_KEY not set in .env');
  process.exit(1);
}

// ── Token Metadata ────────────────────────────────────────────────────────────
const TOKEN_INFO = {
  name:        'VoidKey',
  symbol:      'VOID',
  description: 'Every wallet killed burns VOID. Autonomous deflationary disposal protocol on Solana.',
  twitter:     'https://twitter.com/voidkeyprotocol',
  website:     'https://voidkey.app',
  imageUrl:    'https://raw.githubusercontent.com/mmcneal2394/voidkey/main/assets/void-logo.png',
};

(async () => {
  console.log('\n╔══════════════════════════════════════════════════════════╗');
  console.log('║       🗑  VOIDKEY — Token Launch Script                  ║');
  console.log('╚══════════════════════════════════════════════════════════╝\n');

  // ── Load launch wallet ────────────────────────────────────────────────────
  let launchWallet: Keypair;
  try {
    const raw = JSON.parse(readFileSync(LAUNCH_WALLET_PATH, 'utf-8'));
    launchWallet = Keypair.fromSecretKey(Uint8Array.from(raw));
    console.log(`✓ Launch wallet : ${launchWallet.publicKey.toBase58()}`);
  } catch {
    console.error(`❌ Could not load keypair from ${LAUNCH_WALLET_PATH}`);
    process.exit(1);
  }

  const conn = new Connection(RPC_ENDPOINT, 'confirmed');
  const sdk  = new BagsSDK(BAGS_API_KEY, conn, 'confirmed');

  console.log(`  Network       : ${RPC_ENDPOINT.includes('mainnet') ? 'mainnet-beta' : 'devnet'}`);
  console.log(`  Token         : ${TOKEN_INFO.symbol} — ${TOKEN_INFO.name}`);
  console.log(`  Initial buy   : 0 SOL (pure launch)`);
  console.log(`  Fee config    : 0% (BAGS_CONFIG_TYPE.DEFAULT)\n`);

  // ── Step 1: Upload metadata ────────────────────────────────────────────────
  console.log('📤 Step 1/3 — Uploading token metadata to BAGS...');
  let tokenMint: string;
  try {
    const info = await sdk.tokenLaunch.createTokenInfoAndMetadata(TOKEN_INFO);
    tokenMint  = info.tokenMint;
    console.log(`   ✅ Token mint  : ${tokenMint}`);
    console.log(`   ✅ Metadata    : ${info.tokenMetadata}`);
  } catch (e: any) {
    console.error(`   ❌ Metadata upload failed: ${e.message}`);
    process.exit(1);
  }

  // ── Step 2: Get 0-fee config key ──────────────────────────────────────────
  console.log('\n⚙️  Step 2/3 — Getting 0-fee BAGS config key...');
  let configKey: PublicKey;
  try {
    const configResult = await sdk.config.createBagsFeeShareConfig({
      feeClaimers: [],                     // empty = 0 fee recipients
      payer:       launchWallet.publicKey,
      baseMint:    new PublicKey(tokenMint),
      quoteMint:   new PublicKey('So11111111111111111111111111111111111111112'), // wSOL
      bagsConfigType: BAGS_CONFIG_TYPE.DEFAULT,
    } as any);
    configKey = configResult.meteoraConfigKey;
    console.log(`   ✅ Config key  : ${configKey.toBase58()}`);
  } catch (e: any) {
    // If config creation fails, use the known BAGS default 0-fee config
    console.warn(`   ⚠️  Config creation fallback: using BAGS DEFAULT config`);
    configKey = new PublicKey('AUgLuuEAhKPpYCTBs2Ure6hc5SkR8gRoJEBFnuXFbSQ');
  }

  // ── Step 3: Create launch transaction ────────────────────────────────────
  console.log('\n🚀 Step 3/3 — Building launch transaction...');
  try {
    const launchTx = await sdk.tokenLaunch.createLaunchTransaction({
      metadataUrl:        `https://bags.fm/token/${tokenMint}`,
      tokenMint:          new PublicKey(tokenMint),
      launchWallet:       launchWallet.publicKey,
      initialBuyLamports: 0,              // 0 SOL initial buy
      configKey,
    });

    console.log('   ✅ Launch transaction built');
    console.log('\n📝 Sign and submit the transaction using your wallet:\n');
    console.log('   The transaction has been serialized and must be signed');
    console.log('   by your launch wallet before submission to the network.\n');

    // Save output
    const output = {
      tokenMint,
      configKey:   configKey.toBase58(),
      launchWallet: launchWallet.publicKey.toBase58(),
      timestamp:   new Date().toISOString(),
      network:     RPC_ENDPOINT.includes('mainnet') ? 'mainnet-beta' : 'devnet',
    };
    writeFileSync('./void-token-launch-output.json', JSON.stringify(output, null, 2));
    console.log('   Output saved → ./void-token-launch-output.json\n');

    console.log('═'.repeat(60));
    console.log('✅  VOID TOKEN LAUNCH READY\n');
    console.log('  Copy these into your .env:');
    console.log(`  VOID_TOKEN_MINT=${tokenMint}`);
    console.log(`  VOID_BURN_PER_DISPOSAL=1000000`);
    console.log(`  VOID_BURN_DECIMALS=6`);
    console.log(`  VOID_BURN_AUTHORITY=./burn-authority.json`);
    console.log('═'.repeat(60) + '\n');

  } catch (e: any) {
    console.error(`   ❌ Launch transaction failed: ${e.message}`);
    process.exit(1);
  }
})();
