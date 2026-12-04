/**
 * Where the session lives on the phone (docs/adr/0007-accounts-and-auth.md):
 * - the server address is baked into the build (EXPO_PUBLIC_SERVER_URL in app/.env);
 * - the session token is in the iOS Keychain (expo-secure-store); the password is never kept;
 * - who is signed in (id, username) is in the local DB, next to that user's data (account.ts).
 */
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';


// Must be written out in full: Expo inlines EXPO_PUBLIC_* at build time.
export const SERVER_URL = (process.env.EXPO_PUBLIC_SERVER_URL ?? '').trim().replace(/\/+$/, '');

const TOKEN_KEY = 'session_token';

export interface TokenStore {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
}

/** Keychain on iOS. SecureStore has no web version; the web build is a dev preview only. */
export function deviceTokenStore(): TokenStore {
  if (Platform.OS === 'web') {
    return {
      get: async () => globalThis.localStorage?.getItem(TOKEN_KEY) ?? null,
      set: async (token) => globalThis.localStorage?.setItem(TOKEN_KEY, token),
      clear: async () => globalThis.localStorage?.removeItem(TOKEN_KEY),
    };
  }
  return {
    get: () => SecureStore.getItemAsync(TOKEN_KEY),
    set: (token) => SecureStore.setItemAsync(TOKEN_KEY, token),
    clear: () => SecureStore.deleteItemAsync(TOKEN_KEY),
  };
}
