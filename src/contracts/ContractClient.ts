// ============================================================================
// Contract Client — Midnight contract deploy/call with ZK proof delegation
// ============================================================================

import {
  IContractClient,
  ContractDeployOptions,
  ContractDeployResult,
  ContractCallOptions,
  ContractCallResult,
  ContractQueryResult,
  MidnightErrorCode,
  MidnightError,
  NetworkType,
  NetworkConfig,
} from '../types';
import { createLogger } from '../utils/Logger';
import { IndexerClient } from '../indexer/IndexerClient';
import { TIMEOUTS } from '../core/constants';
import { validateContractSource } from '../utils/Validation';
import {
  type MobilePrivateStateProvider,
  createInMemoryPrivateStateProvider,
} from './MobilePrivateStateProvider';
import {
  type MobileWalletProvider,
} from './MobileWalletProvider';

const logger = createLogger('ContractClient');

/** Maps this SDK's NetworkType to the midnight-js NetworkId string. */
export function toMidnightNetworkId(network: NetworkType): string {
  switch (network) {
    case 'mainnet':
      return 'mainnet';
    case 'preprod':
      return 'preprod';
    case 'testnet':
    default:
      return 'preview';
  }
}

/** JSON-encode a value that may contain bigints (common in circuit results/ledger state). */
function encodeReturnValue(value: unknown): Uint8Array {
  if (value === undefined) return new Uint8Array();
  const json = JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? v.toString() : v));
  return new TextEncoder().encode(json);
}

export type DeploymentStatus =
  | 'pending'
  | 'proving'
  | 'deploying'
  | 'confirmed'
  | 'failed';

export interface ContractClientConfig {
  network: NetworkType;
  indexerClient: IndexerClient;
  networkConfig: NetworkConfig;
  /** Base URL to fetch compiled ZK assets (prover/verifier keys, ZKIR) from. */
  zkAssetBase: string;
  walletProvider: MobileWalletProvider;
  privateStateProvider?: MobilePrivateStateProvider | null;
  privateStateId?: string;
  defaultTimeout?: number;
  onDeploymentStatusChange?: (address: string, status: DeploymentStatus) => void;
}

/**
 * Contract client using midnight-js-contracts under the hood.
 *
 * All transaction building, proof delegation, and submission is handled
 * by the official `@midnight-ntwrk/midnight-js-contracts` and related
 * packages.  This class wires up the mobile providers (proof, private state,
 * ZK config, wallet, indexer) and exposes a streamlined mobile API.
 */
export class ContractClient implements IContractClient {
  private config: ContractClientConfig;
  private privateState: MobilePrivateStateProvider;
  private resolveMidnightJs: (() => Promise<{
    deployContract: any;
    findDeployedContract: any;
    FetchZkConfigProvider: any;
    indexerPublicDataProvider: any;
    httpClientProofProvider: any;
  }>) | null = null;

  constructor(config: ContractClientConfig) {
    this.config = {
      defaultTimeout: TIMEOUTS.contractDeploy,
      privateStateId: 'mobilePrivateState',
      ...config,
    };
    this.privateState =
      config.privateStateProvider ?? createInMemoryPrivateStateProvider();
  }

  /** Lazy-load midnight-js modules (optional peer dependencies) and set the global network ID. */
  private async getMidnightJs() {
    if (!this.resolveMidnightJs) {
      this.resolveMidnightJs = async () => {
        try {
          const [
            { deployContract, findDeployedContract },
            { FetchZkConfigProvider },
            { indexerPublicDataProvider },
            { httpClientProofProvider },
            { setNetworkId },
          ] = await Promise.all([
            import('@midnight-ntwrk/midnight-js-contracts'),
            import('@midnight-ntwrk/midnight-js-fetch-zk-config-provider'),
            import('@midnight-ntwrk/midnight-js-indexer-public-data-provider'),
            import('@midnight-ntwrk/midnight-js-http-client-proof-provider'),
            import('@midnight-ntwrk/midnight-js-network-id'),
          ]);
          // The SDK requires this to be set globally before any provider/tx operation.
          setNetworkId(toMidnightNetworkId(this.config.network));
          return {
            deployContract,
            findDeployedContract,
            FetchZkConfigProvider,
            indexerPublicDataProvider,
            httpClientProofProvider,
          };
        } catch (err) {
          throw new MidnightError(
            MidnightErrorCode.CONTRACT_DEPLOY_FAILED,
            'midnight-js packages are required for contract operations. ' +
            'Install them: npm install @midnight-ntwrk/midnight-js-contracts ' +
            '@midnight-ntwrk/midnight-js-fetch-zk-config-provider ' +
            '@midnight-ntwrk/midnight-js-indexer-public-data-provider ' +
            '@midnight-ntwrk/midnight-js-http-client-proof-provider ' +
            '@midnight-ntwrk/midnight-js-network-id',
            err as Error,
          );
        }
      };
    }
    return this.resolveMidnightJs();
  }

  /** Build the providers object expected by midnight-js-contracts. */
  private async buildProviders(contractAddress?: string) {
    const { indexerPublicDataProvider, FetchZkConfigProvider, httpClientProofProvider } =
      await this.getMidnightJs();

    this.privateState.setContractAddress(contractAddress ?? '');

    const zkConfigPath = this.config.zkAssetBase;
    const zkConfigProvider = new FetchZkConfigProvider(zkConfigPath);

    const publicDataProvider = indexerPublicDataProvider(
      this.config.networkConfig.indexerUrl,
      this.config.networkConfig.indexerWsUrl,
    );

    // The proof server speaks the /check + /prove circuit-level protocol, not this SDK's
    // own ProofProvider (which targets a different /prove-tx-style HTTP contract) — the
    // official adapter is required here.
    const proofProvider = httpClientProofProvider(
      this.config.networkConfig.proofProviderUrl,
      zkConfigProvider,
    );

    return {
      privateStateProvider: this.privateState,
      publicDataProvider,
      zkConfigProvider,
      proofProvider,
      walletProvider: this.config.walletProvider,
      midnightProvider: this.config.walletProvider,
    };
  }

  async deploy(options: ContractDeployOptions): Promise<ContractDeployResult> {
    logger.info('Deploying contract');

    if (!options.compiledContract) {
      const validation = validateContractSource(options.source ?? '');
      if (!validation.valid) {
        throw new MidnightError(
          MidnightErrorCode.INVALID_CONTRACT_SOURCE,
          validation.error ?? 'Invalid contract source',
        );
      }
      throw new MidnightError(
        MidnightErrorCode.CONTRACT_DEPLOY_FAILED,
        'A CompiledContract is required for deployment. ' +
        'Pass options.compiledContract (from @midnight-ntwrk/compact-js) instead of raw source.',
      );
    }

    try {
      this.notifyStatusChange('pending', 'pending');
      this.notifyStatusChange('proving', 'proving');

      const { deployContract: deploy } = await this.getMidnightJs();
      const providers = await this.buildProviders();

      const initialPrivateState = (options as any).initialPrivateState ?? {};
      const privateStateId = this.config.privateStateId!;

      this.notifyStatusChange('deploying', 'deploying');

      const deployed = await deploy(providers, {
        compiledContract: (options as any).compiledContract,
        privateStateId,
        initialPrivateState,
      });

      const address = deployed.deployTxData.public.contractAddress;
      const txHash = deployed.deployTxData.public.txId;
      const blockHeight = deployed.deployTxData.public.blockHeight ?? 0;

      this.notifyStatusChange('confirmed', address);
      logger.info(`Contract deployed: ${address}`);

      return {
        address,
        txHash,
        blockNumber: blockHeight,
      } as ContractDeployResult;
    } catch (error) {
      this.notifyStatusChange('failed', 'failed');
      logger.error('Contract deployment failed', error);

      if (error instanceof MidnightError) throw error;
      throw new MidnightError(
        MidnightErrorCode.CONTRACT_DEPLOY_FAILED,
        `Contract deployment failed: ${error}`,
        error as Error,
      );
    }
  }

  async call(options: ContractCallOptions): Promise<ContractCallResult> {
    logger.info(`Calling contract ${options.address}.${options.method}`);

    if (!options.compiledContract) {
      throw new MidnightError(
        MidnightErrorCode.CONTRACT_CALL_FAILED,
        'A CompiledContract is required for contract calls. ' +
        'Pass options.compiledContract (from @midnight-ntwrk/compact-js).',
      );
    }

    try {
      const { findDeployedContract } = await this.getMidnightJs();
      const providers = await this.buildProviders(options.address);

      const privateStateId = this.config.privateStateId!;

      const contract = await findDeployedContract(providers, {
        contractAddress: options.address,
        compiledContract: (options as any).compiledContract,
        privateStateId,
        initialPrivateState: (options as any).initialPrivateState ?? {},
      });

      const result = await (contract as any).callTx[options.method](
        ...(options.callArgs ?? []),
      );

      // `result.private.result` is the JS-typed value the circuit returned (documented as
      // the safe, non-sensitive subset to extract from the otherwise privacy-sensitive
      // `private` field — see midnight-js-contracts' CallResultPrivate).
      const decoded = (result as any)?.private?.result;

      return {
        txHash: result.public.txId,
        blockNumber: result.public.blockHeight ?? 0,
        returnData: encodeReturnValue(decoded),
      };
    } catch (error) {
      logger.error('Contract call failed', error);

      if (error instanceof MidnightError) throw error;
      throw new MidnightError(
        MidnightErrorCode.CONTRACT_CALL_FAILED,
        `Contract call failed: ${error}`,
        error as Error,
      );
    }
  }

  /**
   * Read-only query of a contract's current on-chain public state.
   *
   * This does NOT invoke a circuit — invoking `callTx[method]()` (as an earlier version of
   * this method did) builds, proves, balances, and submits a real transaction, which is
   * wrong for a read. `method`/`args` are accepted for API compatibility but unused; decode
   * the returned state with the contract's own generated `Contract.ledger()` function.
   */
  async query(
    address: string,
    _method: string,
    _args: Uint8Array,
  ): Promise<ContractQueryResult> {
    logger.debug(`Querying contract state: ${address}`);

    try {
      const state = await this.getState(address);
      if (!state.state) {
        return { returnData: new Uint8Array(), success: false, error: 'Contract not found' };
      }
      return {
        returnData: encodeReturnValue(state.state),
        success: true,
      };
    } catch (error) {
      logger.error('Contract query failed', error);
      return {
        returnData: new Uint8Array(),
        success: false,
        error: error instanceof Error ? error.message : 'Query failed',
      };
    }
  }

  async getState(address: string): Promise<Record<string, unknown>> {
    logger.debug(`Getting contract state: ${address}`);

    try {
      const { indexerPublicDataProvider: idxProvider } = await this.getMidnightJs();
      const idx = idxProvider(
        this.config.networkConfig.indexerUrl,
        this.config.networkConfig.indexerWsUrl,
      );

      const state = await idx.queryContractState(address);
      if (!state) return {};
      return { state };
    } catch (error) {
      logger.error('Failed to get contract state', error);
      return {};
    }
  }

  private notifyStatusChange(status: DeploymentStatus, address: string): void {
    this.config.onDeploymentStatusChange?.(address, status);
  }
}

export function createContractClient(config: ContractClientConfig): ContractClient {
  return new ContractClient(config);
}