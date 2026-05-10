/**
 * Per-file symmetric encryption (AES-256-GCM).
 *
 * Each media upload uses a fresh random key + nonce. The key + nonce are
 * delivered to recipients inside the encrypted message envelope; ciphertext
 * lives in S3. AAD binds the ciphertext to (conversation_id, object_id) so
 * the server cannot replay it into another conversation.
 */
import { aesGcmDecryptWithNonce, aesGcmEncryptWithNonce } from "@/lib/crypto/aes-gcm";

const KEY_BYTES = 32;
const NONCE_BYTES = 12;

export interface EncryptedFile {
  ciphertext: Uint8Array<ArrayBuffer>;
  key: Uint8Array<ArrayBuffer>;
  nonce: Uint8Array<ArrayBuffer>;
}

export function generateMediaKey(): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(KEY_BYTES));
}

export function generateMediaNonce(): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
}

function buildAad(conversationId: string, objectId: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(`hush:media:${conversationId}:${objectId}`);
  const out = new Uint8Array(encoded.byteLength);
  out.set(encoded);
  return out;
}

export async function encryptFile(
  plaintext: Uint8Array<ArrayBuffer>,
  conversationId: string,
  objectId: string,
): Promise<EncryptedFile> {
  const key = generateMediaKey();
  const nonce = generateMediaNonce();
  const ciphertext = await aesGcmEncryptWithNonce(key, nonce, plaintext, buildAad(conversationId, objectId));
  return { ciphertext, key, nonce };
}

export async function decryptFile(
  ciphertext: Uint8Array<ArrayBuffer>,
  key: Uint8Array<ArrayBuffer>,
  nonce: Uint8Array<ArrayBuffer>,
  conversationId: string,
  objectId: string,
): Promise<Uint8Array<ArrayBuffer>> {
  return aesGcmDecryptWithNonce(key, nonce, ciphertext, buildAad(conversationId, objectId));
}
