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
import { ProofProvider } from './ProofProvider';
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

export type DeploymentStatus =
  | 'pending'
  | 'proving'
  | 'deploying'
  | 'confirmed'
  | 'failed';

export interface ContractClientConfig {
  network: NetworkType;
  proofProvider: ProofProvider;
  indexerClient: IndexerClient;
  networkConfig: NetworkConfig;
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
    CompiledContract: any;
    FetchZkConfigProvider: any;
    indexerPublicDataProvider: any;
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

  /** Lazy-load midnight-js modules (optional peer dependencies). */
  private async getMidnightJs() {
    if (!this.resolveMidnightJs) {
      this.resolveMidnightJs = async () => {
        try {
          const [
            { deployContract, findDeployedContract },
            { CompiledContract },
            { FetchZkConfigProvider },
            { indexerPublicDataProvider },
          ] = await Promise.all([
            import('@midnight-ntwrk/midnight-js-contracts'),
            import('@midnight-ntwrk/compact-js'),
            import('@midnight-ntwrk/midnight-js-fetch-zk-config-provider'),
            import('@midnight-ntwrk/midnight-js-indexer-public-data-provider'),
          ]);
          return {
            deployContract,
            findDeployedContract,
            CompiledContract,
            FetchZkConfigProvider,
            indexerPublicDataProvider,
          };
        } catch (err) {
          throw new MidnightError(
            MidnightErrorCode.CONTRACT_DEPLOY_FAILED,
            'midnight-js packages are required for contract operations. ' +
            'Install them: npm install @midnight-ntwrk/midnight-js-contracts ' +
            '@midnight-ntwrk/compact-js @midnight-ntwrk/midnight-js-fetch-zk-config-provider ' +
            '@midnight-ntwrk/midnight-js-indexer-public-data-provider',
            err as Error,
          );
        }
      };
    }
    return this.resolveMidnightJs();
  }

  /** Build the providers object expected by midnight-js-contracts. */
  private async buildProviders(contractAddress?: string) {
    const { indexerPublicDataProvider, FetchZkConfigProvider } = await this.getMidnightJs();

    this.privateState.setContractAddress(contractAddress ?? '');

    const zkConfigPath = this.config.zkAssetBase;
    const zkConfigProvider = new FetchZkConfigProvider(zkConfigPath);

    const publicDataProvider = indexerPublicDataProvider(
      this.config.networkConfig.indexerUrl,
      this.config.networkConfig.indexerWsUrl,
    );

    return {
      privateStateProvider: this.privateState,
      publicDataProvider,
      zkConfigProvider,
      proofProvider: this.config.proofProvider,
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

      return {
        txHash: result.public.txId,
        blockNumber: result.public.blockHeight ?? 0,
        returnData: new Uint8Array(),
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

  async query(
    address: string,
    method: string,
    args: Uint8Array,
  ): Promise<ContractQueryResult> {
    logger.debug(`Querying contract ${address}.${method}`);

    try {
      const { findDeployedContract } = await this.getMidnightJs();
      const providers = await this.buildProviders(address);

      const privateStateId = this.config.privateStateId!;

      try {
        const contract = await findDeployedContract(providers, {
          contractAddress: address,
          compiledContract: (args as any).compiledContract,
          privateStateId,
          initialPrivateState: {},
        });

        const state = await (contract as any).callTx[method]?.();
        return {
          returnData: state ? new TextEncoder().encode(JSON.stringify(state)) : new Uint8Array(),
          success: true,
        };
      } catch {
        return { returnData: new Uint8Array(), success: false, error: 'Contract not found or query failed' };
      }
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

      const state = await (idx as any).queryContractState?.(address);
      if (state?.data) {
        return { data: state.data, blockHeight: state.blockHeight };
      }
      return {};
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