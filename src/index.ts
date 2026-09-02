export const VERSION = '0.1.0';

export {
  MidnightClient,
  createMidnightClient,
  initMidnightSDK,
} from './core/MidnightClient';

export {
  NetworkConfig,
  getNetworkConfig,
  setNetwork,
} from './core/NetworkConfig';

export {
  NETWORK_IDS,
  DEFAULT_DERIVATION_PATH,
  MIDNIGHT_COIN_TYPE,
  DEFAULT_FEES,
  TIMEOUTS,
  DEEP_LINK_SCHEMES,
} from './core/constants';

export {
  MidnightWallet,
  createWallet,
} from './wallet/MidnightWallet';
export type { WalletConfig } from './wallet/MidnightWallet';

export {
  SecureStorage,
  createSecureStorage,
} from './wallet/SecureStorage';

export {
  BiometricAuth,
  createBiometricAuth,
  canUseBiometric,
  promptBiometric,
} from './wallet/BiometricAuth';

export {
  generateMnemonic,
  isValidMnemonic,
  deriveFromMnemonic,
  deriveAddress,
  sign,
  verify,
  HDKeyManager,
  createHDKeyManager,
  generateWallet,
  formatDerivationPath,
  parseDerivationPath,
} from './wallet/KeyDerivation';

export {
  SQLitePrivateState,
  createSQLiteStorage,
} from './storage/SQLitePrivateState';

export { StorageAdapter } from './storage/StorageAdapter';

export {
  TransactionCache,
  createTransactionCache,
} from './storage/TransactionCache';

export {
  ContractClient,
  createContractClient,
} from './contracts/ContractClient';
export type { DeploymentStatus } from './contracts/ContractClient';

export {
  ProofProvider,
  createProofProvider,
} from './contracts/ProofProvider';

export {
  MobileWalletProvider,
  createMobileWalletProvider,
} from './contracts/MobileWalletProvider';
export type {
  MobileWalletProviderConfig,
  MobileSignFn,
} from './contracts/MobileWalletProvider';

export {
  createInMemoryPrivateStateProvider,
  createPersistedPrivateStateProvider,
} from './contracts/MobilePrivateStateProvider';
export type {
  MobilePrivateStateProvider,
  PrivateStateStore,
} from './contracts/MobilePrivateStateProvider';

export {
  IndexerClient,
  createIndexerClient,
  GRAPHQL_QUERIES,
  GRAPHQL_SUBSCRIPTIONS,
} from './indexer/IndexerClient';

export {
  DAppConnector,
  createDAppConnector,
} from './connector/DAppConnector';

export {
  QRScanner,
  createQRScanner,
  scanQRCode,
} from './connector/QRScanner';

export {
  DeepLinkManager,
  createDeepLinkManager,
} from './connector/DeepLinkManager';

export {
  MidnightProtocol,
  createMidnightProtocol,
  PROTOCOL_VERSION as MIDNIGHT_PROTOCOL_VERSION,
} from './connector/MidnightProtocol';

export {
  Logger,
  createLogger,
  getDefaultLogger,
  setLogLevel,
  enableDebugMode,
} from './utils/Logger';

export {
  createMidnightError,
  isMidnightError,
  getUserMessage,
  isRetryable,
  retryAsync,
  withTimeout,
} from './utils/Errors';

export {
  validateMnemonic,
  validateAddress,
  validatePublicKey,
  validateHex,
  validateUrl,
  validateContractSource,
} from './utils/Validation';

export type {
  NetworkType,
  NetworkConfig as NetworkConfigType,
  WalletInfo,
  WalletBalance,
  KeyDerivationPath,
  HDWalletOptions,
  BiometricAuthOptions,
  TxType,
  TxStatus,
  Transaction,
  ContractDeployOptions,
  ContractDeployResult,
  ContractCallOptions,
  ContractCallResult,
  ContractQueryResult,
  ProofProviderConfig,
  IndexerQueryOptions,
  IndexerSubscriptionFilter,
  IndexerSubscriptionEvent,
  DAppRequestMethod,
  DAppRequest,
  DAppResponse,
  IStorageAdapter,
  Entry,
  CachedTransaction,
  MidnightSDKConfig,
  SDKEvent,
  SDKEventPayload,
  ConnectionState,
  ILogger,
  IMidnightWallet,
  IContractClient,
  IIndexerClient,
  IDAppConnector,
  MidnightErrorCode,
  MidnightError,
} from './types';

export { MidnightClient as default } from './core/MidnightClient';