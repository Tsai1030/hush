/**
 * AES-256-GCM seal / open with a 12-byte random IV prepended to the ciphertext.
 *
 * Output layout: [iv (12B)][ciphertext + auth-tag (16B)]
 *
 * Used for: encrypted media files, recovery verifier, exported chat backup.
 * The same primitive is everywhere; passing AAD lets callers bind ciphertexts
 * to context (e.g. media bound to conversation_id + object_id) so a malicious
 * server cannot replay a ciphertext into a different scope.
 */
const NONCE_BYTES = 12;

export async function aesGcmSeal(
  key: Uint8Array<ArrayBuffer>,
  plaintext: Uint8Array<ArrayBuffer>,
  aad?: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const cryptoKey = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const params: AesGcmParams = aad
    ? { name: "AES-GCM", iv, additionalData: aad }
    : { name: "AES-GCM", iv };
  const ct = new Uint8Array(await crypto.subtle.encrypt(params, cryptoKey, plaintext));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv, 0);
  out.set(ct, iv.length);
  return out;
}

export async function aesGcmOpen(
  key: Uint8Array<ArrayBuffer>,
  blob: Uint8Array<ArrayBuffer>,
  aad?: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const cryptoKey = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]);
  const iv = blob.slice(0, NONCE_BYTES);
  const ct = blob.slice(NONCE_BYTES);
  const params: AesGcmParams = aad
    ? { name: "AES-GCM", iv, additionalData: aad }
    : { name: "AES-GCM", iv };
  const pt = await crypto.subtle.decrypt(params, cryptoKey, ct);
  return new Uint8Array(pt);
}

/**
 * Variant for callers that supply their own IV separately rather than packed.
 * Used for media files where (key, nonce) ride along inside the message
 * descriptor rather than being prepended to the ciphertext.
 */
export async function aesGcmEncryptWithNonce(
  key: Uint8Array<ArrayBuffer>,
  nonce: Uint8Array<ArrayBuffer>,
  plaintext: Uint8Array<ArrayBuffer>,
  aad?: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const cryptoKey = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
  const params: AesGcmParams = aad
    ? { name: "AES-GCM", iv: nonce, additionalData: aad }
    : { name: "AES-GCM", iv: nonce };
  return new Uint8Array(await crypto.subtle.encrypt(params, cryptoKey, plaintext));
}

export async function aesGcmDecryptWithNonce(
  key: Uint8Array<ArrayBuffer>,
  nonce: Uint8Array<ArrayBuffer>,
  ciphertext: Uint8Array<ArrayBuffer>,
  aad?: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const cryptoKey = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]);
  const params: AesGcmParams = aad
    ? { name: "AES-GCM", iv: nonce, additionalData: aad }
    : { name: "AES-GCM", iv: nonce };
  return new Uint8Array(await crypto.subtle.decrypt(params, cryptoKey, ciphertext));
}
