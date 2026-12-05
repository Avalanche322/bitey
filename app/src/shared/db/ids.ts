import * as Crypto from 'expo-crypto';

export function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? Crypto.randomUUID();
}
