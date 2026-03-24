/**
 * types.ts — Shared VoidKey Swarm type definitions
 */

export type JobStatus =
  | 'queued'
  | 'scouting'
  | 'executing'
  | 'auditing'
  | 'burning'
  | 'complete'
  | 'failed';

export type AgentRole = 'scout' | 'executor' | 'auditor' | 'reporter' | 'burner';

export interface DisposalRequest {
  /** Base58 pubkey of the wallet to destroy */
  wallet: string;
  /** Recipient safe wallet pubkey */
  toAddress: string;
  /** Optional: raw keypair bytes (Uint8Array JSON) or path to keypair JSON */
  keypairBytes?: number[];
  keypairPath?: string;
  /** RPC endpoint — defaults to env RPC_ENDPOINT or devnet */
  rpcUrl?: string;
  /** If true, burn residual SOL dust to incinerator address */
  burnDust?: boolean;
  /** If true, simulate only — no txs submitted */
  dryRun?: boolean;
  /** Optional webhook URL to POST completion report to */
  webhookUrl?: string;
}

export interface AgentEvent {
  role:      AgentRole;
  timestamp: string;
  message:   string;
  level:     'info' | 'success' | 'warn' | 'error';
}

export interface DisposalJob {
  id:        string;
  status:    JobStatus;
  request:   DisposalRequest;
  createdAt: string;
  updatedAt: string;

  // Populated as pipeline progresses
  manifest?: {
    solBalance:           number;
    tokenAccountCount:    number;
    nftCount:             number;
    totalRentRecoverable: number;
  };
  result?: {
    tokensDrained:       number;
    accountsClosed:      number;
    rentRecoveredSol:    number;
    solDrainedSol:       number;
    dustBurnedSol:       number;
    certificateTxSig:    string | null;
    explorerUrl:         string | null;
    receiptPath:         string | null;
    // VOID token burn
    voidBurnTxSig:       string | null;
    voidBurnAmount:      number | null;  // UI-display amount (e.g. 1000000)
    voidBurnError:       string | null;
  };
  error?:  string;
  events:  AgentEvent[];
}

export interface SwarmHealth {
  status:  'ok' | 'degraded';
  version: string;
  jobs: {
    queued:   number;
    running:  number;
    complete: number;
    failed:   number;
    total:    number;
  };
  uptime: number;
}
