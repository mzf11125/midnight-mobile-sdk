// ============================================================================
// Mobile Wallet Provider — Bridges MidnightWallet to midnight-js WalletProvider
// ============================================================================

import { createLogger } from '../utils/Logger';
import { MidnightError, MidnightErrorCode } from '../types';

const logger = createLogger('MobileWalletProvider');

/**
 * Signature for a function that signs a byte payload and returns a Uint8Array signature.
 * Matches the signing interface expected by the midnight wallet SDK.
 */
export type MobileSignFn = (payload: Uint8Array) => Uint8Array;

/**
 * Configuration for the mobile wallet provider.
 */
export interface MobileWalletProviderConfig {
  /** Hex-encoded coin public key (shielded) */
  coinPublicKey: string;
  /** Hex-encoded encryption public key */
  encryptionPublicKey: string;
  /** Signing function — signs arbitrary byte payloads */
  sign: MobileSignFn;
  /** Submit a finalised transaction to the network relay */
  submitTx: (tx: unknown) => Promise<unknown>;
  /** Optional: balance an unbound transaction (advanced — used by midnight-js-contracts) */
  balanceTx?: (tx: unknown, ttl: Date) => Promise<unknown>;
}

/**
 * WalletProvider & MidnightProvider bridge for mobile.
 *
 * This adapter exposes the interface expected by `@midnight-ntwrk/midnight-js-contracts`
 * (i.e. `deployContract` / `submitCallTx`) so that contracts can be deployed and called
 * from a React Native app without running a full Node.js WalletFacade.
 *
 * Construction:
 *   1. Derive keys from the HD wallet (see MidnightWallet / KeyDerivation)
 *   2. Create this provider with the derived public keys + signing function
 *   3. Pass it into midnight-js-contracts as `walletProvider` and `midnightProvider`
 */
export class MobileWalletProvider {
  private config: MobileWalletProviderConfig;

  constructor(config: MobileWalletProviderConfig) {
    this.config = config;
  }

  // ---- WalletProvider interface ----

  /** Shielded coin public key — hex string */
  getCoinPublicKey(): string {
    return this.config.coinPublicKey;
  }

  /** Encryption public key — hex string */
  getEncryptionPublicKey(): string {
    return this.config.encryptionPublicKey;
  }

  /**
   * Balance an unbound transaction.
   *
   * Called internally by midnight-js-contracts during deploy/call flows.
   * On mobile the balancing (UTXO selection, coin management, DUST) must be
   * provided externally. If `balanceTx` is not configured, throws with guidance.
   */
  async balanceTx(tx: unknown, ttl?: Date): Promise<unknown> {
    if (this.config.balanceTx) {
      logger.debug('Balancing transaction via external balancer');
      return this.config.balanceTx(tx, ttl ?? new Date(Date.now() + 30 * 60 * 1000));
    }

    throw new MidnightError(
      MidnightErrorCode.TRANSACTION_FAILED,
      'Transaction balancing is not available. ' +
      'Provide a balanceTx implementation in MobileWalletProviderConfig, ' +
      'or install @midnight-ntwrk/wallet-sdk-facade for full wallet support.',
    );
  }

  // ---- MidnightProvider interface ----

  /**
   * Submit a finalized transaction to the network.
   */
  async submitTx(tx: unknown): Promise<unknown> {
    try {
      return await this.config.submitTx(tx);
    } catch (error) {
      logger.error('Transaction submission failed', error);
      throw new MidnightError(
        MidnightErrorCode.TRANSACTION_FAILED,
        `Transaction submission failed: ${error}`,
        error as Error,
      );
    }
  }
}

/**
 * Create a MobileWalletProvider from individual key components and signing callback.
 */
export function createMobileWalletProvider(
  config: MobileWalletProviderConfig,
): MobileWalletProvider {
  return new MobileWalletProvider(config);
}