// ============================================================================
// Mobile Private State Provider — SQLite-backed private state for midnight-js
// ============================================================================

import { createLogger } from '../utils/Logger';

const logger = createLogger('MobilePrivateStateProvider');

/**
 * PrivateStateProvider interface compatible with midnight-js-types.
 *
 * Each contract gets its own scope (by contract address) so multiple
 * contracts can share the same underlying storage without collisions.
 */
export interface MobilePrivateStateProvider {
  /** Set the current contract scope */
  setContractAddress(address: string): void;

  /** Store private state for a key */
  set(id: string, state: unknown): Promise<void>;

  /** Retrieve private state for a key */
  get(id: string): Promise<unknown>;

  /** Remove private state for a key */
  remove(id: string): Promise<void>;

  /** Clear all private state for current contract scope */
  clear(): Promise<void>;

  /** Store a signing key for a contract address */
  setSigningKey(address: string, key: unknown): Promise<void>;

  /** Retrieve signing key for a contract address */
  getSigningKey(address: string): Promise<unknown>;

  /** Remove signing key */
  removeSigningKey(address: string): Promise<void>;

  /** Clear all signing keys */
  clearSigningKeys(): Promise<void>;

  /** Export all private states (for migration) */
  exportPrivateStates(): Promise<Array<{ id: string; state: unknown }>>;

  /** Import private states (from migration) */
  importPrivateStates(states: Array<{ id: string; state: unknown }>): Promise<void>;

  /** Export signing keys (for migration) */
  exportSigningKeys(): Promise<Array<{ address: string; key: unknown }>>;

  /** Import signing keys (from migration) */
  importSigningKeys(keys: Array<{ address: string; key: unknown }>): Promise<void>;
}

/**
 * Backing storage interface — any LevelDB/SQLite adapter with put/get/del.
 *
 * `getKeys`/`delBatch` are optional: when present (e.g. SQLitePrivateState), they
 * enable a real prefix-scoped `clear()`/`clearSigningKeys()` instead of a no-op.
 */
export interface PrivateStateStore {
  get(key: string): Promise<Uint8Array | undefined>;
  put(key: string, value: Uint8Array): Promise<void>;
  del(key: string): Promise<void>;
  close(): Promise<void>;
  getKeys?(opts?: { gte?: string; lte?: string; limit?: number }): Promise<string[]>;
  delBatch?(keys: string[]): Promise<void>;
}

/**
 * Create an in-memory private state provider.
 * Suitable for development and cases where contract state is ephemeral.
 */
export function createInMemoryPrivateStateProvider(): MobilePrivateStateProvider {
  let scope = '';
  const stateStore = new Map<string, unknown>();
  const signingKeyStore = new Map<string, unknown>();
  const key = (id: string) => `${scope}:${id}`;

  return {
    setContractAddress(address: string) {
      scope = address;
    },

    async set(id: string, state: unknown) {
      stateStore.set(key(id), state);
    },

    async get(id: string) {
      return stateStore.get(key(id)) ?? null;
    },

    async remove(id: string) {
      stateStore.delete(key(id));
    },

    async clear() {
      const prefix = `${scope}:`;
      for (const k of stateStore.keys()) {
        if (k.startsWith(prefix)) stateStore.delete(k);
      }
    },

    async setSigningKey(address: string, k: unknown) {
      signingKeyStore.set(address, k);
    },

    async getSigningKey(address: string) {
      return signingKeyStore.get(address) ?? null;
    },

    async removeSigningKey(address: string) {
      signingKeyStore.delete(address);
    },

    async clearSigningKeys() {
      signingKeyStore.clear();
    },

    async exportPrivateStates() {
      return Array.from(stateStore.entries()).map(([id, state]) => ({ id, state }));
    },

    async importPrivateStates(states) {
      for (const { id, state } of states) {
        stateStore.set(id, state);
      }
    },

    async exportSigningKeys() {
      return Array.from(signingKeyStore.entries()).map(([address, key]) => ({ address, key }));
    },

    async importSigningKeys(keys) {
      for (const { address, key } of keys) {
        signingKeyStore.set(address, key);
      }
    },
  };
}

/**
 * Create a persisted (SQLite) private state provider.
 *
 * Maps midnight-js PrivateStateProvider semantics onto the SDK's SQLitePrivateState
 * adapter.  Each contract gets its own namespace via a `contract:` prefix.
 */
export function createPersistedPrivateStateProvider(
  store: PrivateStateStore,
): MobilePrivateStateProvider {
  let scope = '';
  const prefix = (id: string) => `contract:${scope}:${id}`;
  const signingKeyPrefix = 'signing_key:';

  /** Delete every stored key whose name starts with `keyPrefix`, if the store supports scans. */
  const clearByPrefix = async (keyPrefix: string): Promise<void> => {
    if (!store.getKeys || !store.delBatch) {
      logger.warn(`Store does not support scoped clear (missing getKeys/delBatch) for prefix: ${keyPrefix}`);
      return;
    }
    const keys = await store.getKeys({ gte: keyPrefix, lte: keyPrefix + '￿' });
    if (keys.length > 0) {
      await store.delBatch(keys);
    }
  };

  const encodeState = (state: unknown): Uint8Array => {
    const json = JSON.stringify(state);
    return new TextEncoder().encode(json);
  };

  const decodeState = (raw: Uint8Array): unknown => {
    const json = new TextDecoder().decode(raw);
    try {
      return JSON.parse(json);
    } catch {
      return null;
    }
  };

  return {
    setContractAddress(address: string) {
      scope = address;
    },

    async set(id: string, state: unknown) {
      try {
        await store.put(prefix(id), encodeState(state));
      } catch (err) {
        logger.error('Failed to store private state', err);
      }
    },

    async get(id: string) {
      try {
        const raw = await store.get(prefix(id));
        if (!raw) return null;
        return decodeState(raw);
      } catch (err) {
        logger.error('Failed to read private state', err);
        return null;
      }
    },

    async remove(id: string) {
      try {
        await store.del(prefix(id));
      } catch (err) {
        logger.error('Failed to remove private state', err);
      }
    },

    async clear() {
      await clearByPrefix(`contract:${scope}:`);
    },

    async setSigningKey(address: string, key: unknown) {
      try {
        await store.put(signingKeyPrefix + address, encodeState(key));
      } catch (err) {
        logger.error('Failed to store signing key', err);
      }
    },

    async getSigningKey(address: string) {
      try {
        const raw = await store.get(signingKeyPrefix + address);
        if (!raw) return null;
        return decodeState(raw);
      } catch (err) {
        logger.error('Failed to read signing key', err);
        return null;
      }
    },

    async removeSigningKey(address: string) {
      try {
        await store.del(signingKeyPrefix + address);
      } catch (err) {
        logger.error('Failed to remove signing key', err);
      }
    },

    async clearSigningKeys() {
      await clearByPrefix(signingKeyPrefix);
    },

    async exportPrivateStates() {
      return [];
    },

    async importPrivateStates() {
    },

    async exportSigningKeys() {
      return [];
    },

    async importSigningKeys() {
    },
  };
}