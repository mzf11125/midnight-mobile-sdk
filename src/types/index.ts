// ============================================================================
// Midnight Network Types
// ============================================================================

/** Supported Midnight networks */
export type NetworkType = 'testnet' | 'preprod' | 'mainnet';

/** Network configuration endpoints */
export interface NetworkConfig {
  networkId: number;
  indexerUrl: string;
  indexerWsUrl: string;
  proofProviderUrl: string;
  ledgerUrl: string;
  zkConfigUrl: string;
}

export interface WalletInfo {
  address: string;
  publicKey: string;
  network: NetworkType;
}

export interface WalletBalance {
  available: bigint;
  total: bigint;
  locked: bigint;
  pending: bigint;
}

export type TxType = 'transfer' | 'contract_deploy' | 'contract_call' | 'stake' | 'unstake';
export type TxStatus = 'pending' | 'confirmed' | 'failed' | 'unknown';

export interface Transaction {
  hash: string;
  type: TxType;
  status: TxStatus;
  from: string;
  to: string | null;
  amount: bigint;
  fee: bigint;
  timestamp: number;
  blockNumber: number | null;
  contractAddress?: string;
  method?: string;
  metadata?: Record<string, unknown>;
}

export interface ContractDeployOptions {
  source?: string;
  compiledContract?: any;
  initialPrivateState?: Record<string, unknown>;
  args?: Uint8Array;
  maxFee?: bigint;
  timeout?: number;
}

export interface ContractCallOptions {
  address: string;
  method: string;
  args: Uint8Array;
  compiledContract?: any;
  callArgs?: any[];
  initialPrivateState?: Record<string, unknown>;
  value?: bigint;
  maxFee?: bigint;
  timeout?: number;
}

export interface ContractDeployResult {
  address: string;
  txHash: string;
  blockNumber: number;
}

export interface ContractCallResult {
  txHash: string;
  blockNumber: number;
  returnData: Uint8Array;
}

export interface ContractQueryResult {
  returnData: Uint8Array;
  success: boolean;
  error?: string;
}

export interface ProofProviderConfig {
  endpoint: string;
  authToken?: string;
  timeout?: number;
}

export interface IndexerQueryOptions {
  afterTxHash?: string;
  limit?: number;
  type?: TxType;
  contractAddress?: string;
}

export interface IndexerSubscriptionFilter {
  address?: string;
  contractAddress?: string;
  txTypes?: TxType[];
}

export interface IndexerSubscriptionEvent<T = unknown> {
  type: 'new_tx' | 'new_block' | 'tx_update' | 'contract_event';
  data: T;
  timestamp: number;
}

export type DAppRequestMethod =
  | 'sign_transaction'
  | 'sign_message'
  | 'get_address'
  | 'get_balance'
  | 'send_transaction'
  | 'deploy_contract'
  | 'call_contract';

export interface DAppRequest {
  id: string;
  method: DAppRequestMethod;
  params: Record<string, unknown>;
  callback: string;
  timestamp: number;
}

export interface DAppResponse {
  id: string;
  approved: boolean;
  result?: unknown;
  error?: string;
  timestamp: number;
}

export interface BiometricAuthOptions {
  prompt?: string;
  cancelLabel?: string;
  fallbackToDevicePasscode?: boolean;
}

export type SecureKeyType =
  | 'hd_mnemonic'
  | 'hd_private_key'
  | 'wallet_public_key'
  | 'wallet_address'
  | 'biometric_enabled'
  | 'wallet_config';

export interface IStorageAdapter {
  get(key: string): Promise<Uint8Array | undefined>;
  put(key: string, value: Uint8Array): Promise<void>;
  del(key: string): Promise<void>;
  getBatch(keys: string[]): Promise<(Uint8Array | undefined)[]>;
  putBatch(entries: Array<{ key: string; value: Uint8Array }>): Promise<void>;
  delBatch(keys: string[]): Promise<void>;
  iterator(opts?: { gte?: string; lte?: string; limit?: number }): AsyncIterableIterator<Entry>;
  clear(): Promise<void>;
  close(): Promise<void>;
}

export interface Entry {
  key: string;
  value: Uint8Array;
}

export interface CachedTransaction {
  id: string;
  transaction: Uint8Array;
  createdAt: number;
  retryCount: number;
  network: NetworkType;
  priority: 'high' | 'normal' | 'low';
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'none';

export interface ILogger {
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
  setLevel(level: LogLevel): void;
}

export interface MidnightSDKConfig {
  network: NetworkType;
  customEndpoints?: Partial<NetworkConfig>;
  dbName?: string;
  debug?: boolean;
  logger?: ILogger;
  requireBiometrics?: boolean;
  proofProvider?: ProofProviderConfig;
  zkAssetBase?: string;
  walletProvider?: any;
  privateStateProvider?: any;
}

export type SDKEvent =
  | 'ready'
  | 'sync_start'
  | 'sync_progress'
  | 'sync_complete'
  | 'sync_error'
  | 'new_transaction'
  | 'balance_update'
  | 'dapp_request'
  | 'connection_state';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'syncing' | 'error';

export interface EventPayload {
  type: SDKEvent;
  timestamp: number;
}

export interface SyncProgressEvent extends EventPayload {
  type: 'sync_progress';
  progress: number;
  blocksRemaining: number;
}

export interface BalanceUpdateEvent extends EventPayload {
  type: 'balance_update';
  address: string;
  oldBalance: WalletBalance;
  newBalance: WalletBalance;
}

export interface DAppRequestEvent extends EventPayload {
  type: 'dapp_request';
  request: DAppRequest;
}

export interface ConnectionStateEvent extends EventPayload {
  type: 'connection_state';
  state: ConnectionState;
  error?: string;
}

export type SDKEventPayload =
  | EventPayload
  | SyncProgressEvent
  | BalanceUpdateEvent
  | DAppRequestEvent
  | ConnectionStateEvent;

export interface KeyDerivationPath {
  purpose: number;
  coinType: number;
  account: number;
  change: number;
  index: number;
}

export interface HDWalletOptions {
  mnemonic?: string;
  passphrase?: string;
  path?: KeyDerivationPath;
  language?: 'english' | 'chinese' | 'japanese' | 'spanish' | 'french';
}

export interface IMidnightWallet {
  create(options?: HDWalletOptions): Promise<WalletInfo>;
  import(mnemonic: string, options?: Partial<HDWalletOptions>): Promise<WalletInfo>;
  getWalletInfo(): Promise<WalletInfo>;
  getBalance(): Promise<WalletBalance>;
  signTransaction(tx: Uint8Array): Promise<Uint8Array>;
  signMessage(message: Uint8Array): Promise<Uint8Array>;
  verifySignature(message: Uint8Array, signature: Uint8Array, address: string): boolean;
  lock(): Promise<void>;
  unlock(biometric?: boolean): Promise<boolean>;
  isUnlocked(): boolean;
  wipe(): Promise<void>;
}

export interface IContractClient {
  deploy(options: ContractDeployOptions): Promise<ContractDeployResult>;
  call(options: ContractCallOptions): Promise<ContractCallResult>;
  /**
   * Read-only read of a contract's current on-chain public state. Does not invoke a
   * circuit or submit a transaction. `method`/`args` are reserved for API compatibility.
   */
  query(address: string, method: string, args: Uint8Array): Promise<ContractQueryResult>;
  getState(address: string): Promise<Record<string, unknown>>;
}

export interface IIndexerClient {
  getTransactions(address: string, options?: IndexerQueryOptions): Promise<Transaction[]>;
  getTransaction(hash: string): Promise<Transaction | null>;
  getBalance(address: string): Promise<WalletBalance>;
  subscribe(filter: IndexerSubscriptionFilter, callback: (event: IndexerSubscriptionEvent) => void): () => void;
  query<T = unknown>(query: string, variables?: Record<string, unknown>): Promise<T>;
}

export interface IDAppConnector {
  handleDeepLink(url: string): Promise<void>;
  approveRequest(request: DAppRequest, result?: unknown): Promise<void>;
  rejectRequest(request: DAppRequest, reason?: string): Promise<void>;
  generateConnectionQR(): Promise<string>;
  scanQRCode(): Promise<DAppRequest>;
}

export enum MidnightErrorCode {
  UNKNOWN = 0,
  NETWORK_ERROR = 1,
  TIMEOUT = 2,
  INVALID_RESPONSE = 3,

  WALLET_NOT_FOUND = 100,
  WALLET_LOCKED = 101,
  WALLET_ALREADY_EXISTS = 102,
  INVALID_MNEMONIC = 103,
  KEY_DERivation_FAILED = 104,
  BIOMETRIC_NOT_AVAILABLE = 105,
  BIOMETRIC_FAILED = 106,
  BIOMETRIC_DISMISSED = 107,

  TRANSACTION_FAILED = 200,
  INSUFFICIENT_BALANCE = 201,
  INVALID_TRANSACTION = 202,
  TRANSACTION_REJECTED = 203,
  TRANSACTION_TIMEOUT = 204,

  CONTRACT_DEPLOY_FAILED = 300,
  CONTRACT_CALL_FAILED = 301,
  CONTRACT_QUERY_FAILED = 302,
  PROOF_GENERATION_FAILED = 303,
  INVALID_CONTRACT_SOURCE = 304,

  STORAGE_ERROR = 400,
  DATABASE_CORRUPTED = 401,
  MIGRATION_FAILED = 402,

  INVALID_DAPP_REQUEST = 500,
  DAPP_NOT_APPROVED = 501,
  DAPP_CONNECTION_FAILED = 502,
  INVALID_QR_CODE = 503,
}

export class MidnightError extends Error {
  constructor(
    public code: MidnightErrorCode,
    message: string,
    public cause?: Error,
  ) {
    super(message);
    this.name = 'MidnightError';
  }
}

export { EventEmitter as EventEmitter } from 'eventemitter3';