// ============================================================================
// Midnight Client - Main SDK Entry Point
// ============================================================================

import { EventEmitter } from 'eventemitter3';
import {
  MidnightSDKConfig,
  NetworkType,
  WalletInfo,
  WalletBalance,
  Transaction,
  ContractDeployOptions,
  ContractDeployResult,
  ContractCallOptions,
  ContractCallResult,
  IndexerQueryOptions,
  IndexerSubscriptionEvent,
  DAppRequest,
  SDKEvent,
  SDKEventPayload,
  ConnectionState,
  IMidnightWallet,
  IContractClient,
  IIndexerClient,
  MidnightError,
  MidnightErrorCode,
} from '../types';
import { NetworkConfig } from './NetworkConfig';
import { createLogger } from '../utils/Logger';
import { createSQLiteStorage } from '../storage/SQLitePrivateState';
import { createTransactionCache } from '../storage/TransactionCache';
import { SecureStorage, createSecureStorage } from '../wallet/SecureStorage';
import { BiometricAuth, createBiometricAuth } from '../wallet/BiometricAuth';
import { createWallet, WalletConfig } from '../wallet/MidnightWallet';
import { ProofProvider, createProofProvider } from '../contracts/ProofProvider';
import { createContractClient, toMidnightNetworkId } from '../contracts/ContractClient';
import {
  createMobileWalletProvider,
  type MobileWalletProvider,
  type MobileWalletProviderConfig,
} from '../contracts/MobileWalletProvider';
import {
  createPersistedPrivateStateProvider,
  type MobilePrivateStateProvider,
} from '../contracts/MobilePrivateStateProvider';
import { IndexerClient, createIndexerClient } from '../indexer/IndexerClient';
import { createDAppConnector } from '../connector/DAppConnector';
import { DeepLinkManager, createDeepLinkManager } from '../connector/DeepLinkManager';
import { QRScanner, createQRScanner } from '../connector/QRScanner';

const logger = createLogger('MidnightClient');

export class MidnightClient extends EventEmitter {
  private config: MidnightSDKConfig;
  private storage: any = null;
  private secureStorage: SecureStorage | null = null;
  private biometric: BiometricAuth | null = null;
  private wallet: IMidnightWallet | null = null;
  private proofProvider: ProofProvider | null = null;
  private contractClient: IContractClient | null = null;
  private indexerClient: IIndexerClient | null = null;
  private dappConnector: any = null;
  private deepLinkManager: DeepLinkManager | null = null;
  private qrScanner: QRScanner | null = null;
  private mobileWalletProvider: MobileWalletProvider | null = null;
  private privateStateProvider: MobilePrivateStateProvider | null = null;
  private state: ConnectionState = 'disconnected';

  constructor(config: MidnightSDKConfig) {
    super();
    this.config = config;
  }

  async initialize(): Promise<void> {
    logger.info('Initializing Midnight Mobile SDK');

    try {
      this.updateState('connecting');

      await this.syncNetworkId();

      const networkConfig = NetworkConfig.getInstance();
      if (this.config.customEndpoints) {
        networkConfig.registerNetwork(this.config.network, {
          ...networkConfig.getConfig(this.config.network),
          ...this.config.customEndpoints,
        } as any);
      } else {
        networkConfig.setCurrentNetwork(this.config.network);
      }

      const dbName = this.config.dbName ?? 'midnight_mobile_sdk';
      this.storage = await createSQLiteStorage(dbName);

      await createTransactionCache(this.storage);

      this.secureStorage = await createSecureStorage();

      this.biometric = await createBiometricAuth();

      const walletConfig: WalletConfig = {
        network: this.config.network,
        requireBiometrics: this.config.requireBiometrics ?? true,
        autoLockTimeout: 300000,
      };

      const walletExists = await this.secureStorage.has('hd_mnemonic');

      if (walletExists && this.secureStorage && this.biometric) {
        this.wallet = await createWallet(this.secureStorage, this.biometric, walletConfig);
      }

      if (this.config.proofProvider) {
        this.proofProvider = createProofProvider(this.config.proofProvider);
      } else {
        const endpoints = networkConfig.getCurrentConfig();
        this.proofProvider = createProofProvider({
          endpoint: endpoints.proofProviderUrl,
        });
      }

      if (this.config.privateStateProvider) {
        this.privateStateProvider = this.config.privateStateProvider;
      } else {
        this.privateStateProvider = createPersistedPrivateStateProvider(this.storage);
      }

      this.indexerClient = await createIndexerClient(
        networkConfig.getCurrentConfig(),
      );

      if (this.config.walletProvider) {
        this.mobileWalletProvider = this.config.walletProvider;
        this.contractClient = this.buildContractClient(networkConfig.getCurrentConfig());
      } else {
        // No fake fallback: deploy/call/query throw a clear error until the app calls
        // configureWalletProvider() with a real signer.
        this.mobileWalletProvider = null;
        this.contractClient = null;
      }

      this.dappConnector = createDAppConnector();
      this.deepLinkManager = createDeepLinkManager();
      this.deepLinkManager.setDAppConnector(this.dappConnector);

      this.qrScanner = createQRScanner();

      this.setupEventForwarding();

      this.updateState('connected');
      this.emit('ready', this.createEventPayload('ready'));

      logger.info('Midnight Mobile SDK initialized successfully');
    } catch (error) {
      logger.error('Failed to initialize SDK', error);
      this.updateState('error');
      throw error;
    }
  }

  configureWalletProvider(config: MobileWalletProviderConfig): void {
    this.mobileWalletProvider = createMobileWalletProvider(config);
    this.contractClient = this.buildContractClient(NetworkConfig.getInstance().getCurrentConfig());
  }

  /** Build a ContractClient wired to the currently configured mobile wallet provider. */
  private buildContractClient(currentNetworkConfig: ReturnType<NetworkConfig['getCurrentConfig']>): IContractClient {
    return createContractClient({
      network: this.config.network,
      indexerClient: this.indexerClient as IndexerClient,
      networkConfig: currentNetworkConfig,
      zkAssetBase: this.config.zkAssetBase ?? '/zk',
      walletProvider: this.mobileWalletProvider!,
      privateStateProvider: this.privateStateProvider!,
      privateStateId: 'mobilePrivateState',
    });
  }

  /** Sync the global midnight-js network ID (required before any midnight-js SDK operation). */
  private async syncNetworkId(): Promise<void> {
    try {
      const { setNetworkId } = await import('@midnight-ntwrk/midnight-js-network-id');
      setNetworkId(toMidnightNetworkId(this.config.network));
    } catch {
      // Package not installed — fine for wallet-only usage; contract operations will
      // fail with a clear error (from ContractClient) if attempted.
    }
  }

  async createWallet(): Promise<WalletInfo> {
    if (!this.wallet) {
      throw new Error('Wallet not initialized. Call initialize() first.');
    }

    logger.info('Creating new wallet');
    const info = await this.wallet.create();
    this.emit('wallet_created', info);
    return info;
  }

  async importWallet(mnemonic: string): Promise<WalletInfo> {
    if (!this.wallet) {
      throw new Error('Wallet not initialized. Call initialize() first.');
    }

    logger.info('Importing wallet');
    const info = await this.wallet.import(mnemonic);
    this.emit('wallet_imported', info);
    return info;
  }

  async hasWallet(): Promise<boolean> {
    if (!this.wallet) return false;
    return await (this.wallet as any).exists();
  }

  async getWalletInfo(): Promise<WalletInfo> {
    if (!this.wallet) throw new Error('Wallet not initialized');
    return await this.wallet.getWalletInfo();
  }

  async getBalance(): Promise<WalletBalance> {
    if (!this.indexerClient) throw new Error('Indexer client not initialized');
    const info = await this.getWalletInfo();
    return await this.indexerClient.getBalance(info.address);
  }

  async getTransactions(options?: IndexerQueryOptions): Promise<Transaction[]> {
    if (!this.indexerClient) throw new Error('Indexer client not initialized');
    const info = await this.getWalletInfo();
    return await this.indexerClient.getTransactions(info.address, options);
  }

  subscribeToTransactions(callback: (tx: Transaction) => void): () => void {
    if (!this.indexerClient) throw new Error('Indexer client not initialized');
    return this.indexerClient.subscribe(
      { address: async () => (await this.getWalletInfo()).address } as any,
      (event: IndexerSubscriptionEvent) => {
        if (event.type === 'new_tx') {
          const txs = event.data as Transaction[];
          txs.forEach(callback);
        }
      },
    );
  }

  async deployContract(options: ContractDeployOptions): Promise<ContractDeployResult> {
    if (!this.contractClient) {
      throw new MidnightError(
        MidnightErrorCode.CONTRACT_DEPLOY_FAILED,
        'No wallet provider configured. Call configureWalletProvider() before deploying contracts.',
      );
    }
    return await this.contractClient.deploy(options);
  }

  async callContract(options: ContractCallOptions): Promise<ContractCallResult> {
    if (!this.contractClient) {
      throw new MidnightError(
        MidnightErrorCode.CONTRACT_CALL_FAILED,
        'No wallet provider configured. Call configureWalletProvider() before calling contracts.',
      );
    }
    return await this.contractClient.call(options);
  }

  async queryContract(address: string, method: string, args: Uint8Array): Promise<unknown> {
    if (!this.contractClient) {
      throw new MidnightError(
        MidnightErrorCode.CONTRACT_QUERY_FAILED,
        'No wallet provider configured. Call configureWalletProvider() before querying contracts.',
      );
    }
    const result = await this.contractClient.query(address, method, args);
    return result.returnData;
  }

  async handleDeepLink(url: string): Promise<void> {
    if (!this.deepLinkManager) throw new Error('Deep link manager not initialized');
    await this.deepLinkManager.processDeepLink(url);
  }

  async approveDAppRequest(request: DAppRequest, result?: unknown): Promise<void> {
    if (!this.dappConnector) throw new Error('DApp connector not initialized');
    await this.dappConnector.approveRequest(request, result);
  }

  async rejectDAppRequest(request: DAppRequest, reason?: string): Promise<void> {
    if (!this.dappConnector) throw new Error('DApp connector not initialized');
    await this.dappConnector.rejectRequest(request, reason);
  }

  async scanQRCode(): Promise<string> {
    if (!this.qrScanner) throw new Error('QR scanner not initialized');
    return new Promise((resolve, reject) => {
      this.qrScanner!.startScanning((result: any) => {
        resolve(result.data);
        this.qrScanner!.stopScanning();
      }).catch(reject);
    });
  }

  async lockWallet(): Promise<void> {
    if (!this.wallet) return;
    await this.wallet.lock();
    this.emit('wallet_locked');
  }

  async unlockWallet(biometric: boolean = true): Promise<boolean> {
    if (!this.wallet) return false;
    const unlocked = await this.wallet.unlock(biometric);
    if (unlocked) this.emit('wallet_unlocked');
    return unlocked;
  }

  isWalletUnlocked(): boolean {
    return this.wallet?.isUnlocked() ?? false;
  }

  setNetwork(network: NetworkType): void {
    this.config.network = network;
    NetworkConfig.getInstance().setCurrentNetwork(network);
    void this.syncNetworkId();
    if (this.wallet) {
      void (this.wallet as any).setNetwork(network);
    }
    this.emit('network_changed', network);
  }

  getNetwork(): NetworkType {
    return this.config.network;
  }

  getConnectionState(): ConnectionState {
    return this.state;
  }

  async disconnect(): Promise<void> {
    logger.info('Disconnecting Midnight SDK');
    if (this.wallet) await this.wallet.lock();
    if (this.indexerClient) {
      if (typeof (this.indexerClient as any).disconnect === 'function') {
        await (this.indexerClient as any).disconnect();
      }
    }
    if (this.deepLinkManager) await this.deepLinkManager.stopListening();
    if (this.storage) await this.storage.close();
    this.removeAllListeners();
    this.state = 'disconnected';
  }

  getWallet(): IMidnightWallet | null {
    return this.wallet;
  }

  getContractClient(): IContractClient | null {
    return this.contractClient;
  }

  getIndexerClient(): IIndexerClient | null {
    return this.indexerClient;
  }

  getDAppConnector(): any {
    return this.dappConnector;
  }

  getQRScanner(): QRScanner | null {
    return this.qrScanner;
  }

  getMobileWalletProvider(): MobileWalletProvider | null {
    return this.mobileWalletProvider;
  }

  private setupEventForwarding(): void {
    if (this.dappConnector) {
      this.dappConnector.on('request', (request: DAppRequest) => {
        this.emit('dapp_request', this.createEventPayload('dapp_request', { request }));
      });
    }

    if (this.indexerClient) {
      this.indexerClient.subscribe(
        { address: async () => (await this.getWalletInfo()).address } as any,
        (event: IndexerSubscriptionEvent) => {
          this.emit('new_transaction', this.createEventPayload('new_transaction', { event }));
        },
      );
    }
  }

  private updateState(state: ConnectionState): void {
    this.state = state;
    this.emit('connection_state', this.createEventPayload('connection_state', { state }));
  }

  private createEventPayload(type: SDKEvent, extra?: Record<string, unknown>): SDKEventPayload {
    return { type, timestamp: Date.now(), ...extra };
  }
}

export async function createMidnightClient(config: MidnightSDKConfig): Promise<MidnightClient> {
  const client = new MidnightClient(config);
  await client.initialize();
  return client;
}

export async function initMidnightSDK(network: NetworkType): Promise<MidnightClient> {
  return createMidnightClient({ network, requireBiometrics: true, debug: false });
}