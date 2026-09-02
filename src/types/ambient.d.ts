// ============================================================================
// Ambient module declarations for optional peer dependencies
//
// Only for modules actually imported somewhere in src/ that aren't installed
// as real devDependencies. The @midnight-ntwrk/midnight-js-* / compact-js
// packages used by ContractClient are real devDependencies now (see
// package.json) and get their real types from node_modules — no stub needed.
// ============================================================================

// React Native and Expo modules (may not be installed in CI/test environments)
declare module 'react-native' {
  export const Linking: {
    getInitialURL(): Promise<string | null>;
    addEventListener(
      event: string,
      handler: (payload: { url: string }) => void,
    ): { remove(): void };
  };
}

declare module 'expo-secure-store' {
  const SecureStore: {
    getItemAsync(key: string, options?: any): Promise<string | null>;
    setItemAsync(key: string, value: string, options?: any): Promise<void>;
    deleteItemAsync(key: string, options?: any): Promise<void>;
  };
  export default SecureStore;
}

declare module 'expo-local-authentication' {
  const LocalAuthentication: {
    authenticateAsync(options?: {
      promptMessage?: string;
      cancelLabel?: string;
      fallbackLabel?: string;
    }): Promise<{ success: boolean; error?: string; warning?: string }>;
    hasHardwareAsync(): Promise<boolean>;
    isEnrolledAsync(): Promise<boolean>;
    supportedAuthenticationTypesAsync(): Promise<number[]>;
  };
  export default LocalAuthentication;
}

declare module 'react-native-vision-camera' {
  export const Camera: any;
  export function getAvailableCameraDevices(): Promise<any[]>;
  export function requestCameraPermission(): Promise<string>;
}

declare module 'react-native-quick-sqlite' {
  const SQLite: {
    open(name: string): any;
    close(db: any): void;
    execute(db: any, sql: string, params: any[]): any;
    executeAsync(db: any, sql: string, params: any[]): Promise<any>;
    delete(db: any): void;
  };
  export default SQLite;
}

// Node.js modules that may not be available in React Native
declare module 'node-fetch' {
  const nodeFetch: typeof fetch;
  export default nodeFetch;
}

declare module 'elliptic' {
  export const ec: any;
}
