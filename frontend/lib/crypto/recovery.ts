import { generateMnemonic, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english";
import { argon2id } from "hash-wasm";

import { aesGcmOpen, aesGcmSeal } from "@/lib/crypto/aes-gcm";

export const RECOVERY_KDF_PARAMS = {
  algorithm: "argon2id" as const,
  memory_kib: 65536,
  iterations: 3,
  parallelism: 1,
  key_length: 32,
};

export type RecoveryKdfParams = typeof RECOVERY_KDF_PARAMS;

const RECOVERY_SALT_BYTES = 16;
const PHRASE_ENTROPY_BITS = 256;

export function generateRecoveryPhrase(): string {
  return generateMnemonic(wordlist, PHRASE_ENTROPY_BITS);
}

export function isValidRecoveryPhrase(phrase: string): boolean {
  return validateMnemonic(phrase.trim(), wordlist);
}

export function generateRecoverySalt(): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(RECOVERY_SALT_BYTES));
}

export async function deriveRecoveryKey(
  phrase: string,
  salt: Uint8Array<ArrayBuffer>,
  params: RecoveryKdfParams = RECOVERY_KDF_PARAMS,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = (await argon2id({
    password: phrase.normalize("NFKD"),
    salt,
    parallelism: params.parallelism,
    iterations: params.iterations,
    memorySize: params.memory_kib,
    hashLength: params.key_length,
    outputType: "binary",
  })) as Uint8Array;
  return new Uint8Array(key);
}

export function encryptVerifier(
  recoveryKey: Uint8Array<ArrayBuffer>,
  plaintext: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  return aesGcmSeal(recoveryKey, plaintext);
}

export function decryptVerifier(
  recoveryKey: Uint8Array<ArrayBuffer>,
  blob: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  return aesGcmOpen(recoveryKey, blob);
}

export function uuidToBytes(uuid: string): Uint8Array<ArrayBuffer> {
  const hex = uuid.replace(/-/g, "");
  if (hex.length !== 32) throw new Error(`Invalid UUID: ${uuid}`);
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
