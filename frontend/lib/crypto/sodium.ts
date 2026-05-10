/**
 * Crypto primitives. We standardise on tweetnacl (NaCl bindings, pure JS) for
 * X25519 + Salsa20-Poly1305. Pure-JS so it builds cleanly under webpack and
 * avoids the WASM resolution issues that affect libsodium-wrappers + Next.js.
 */
import nacl from "tweetnacl";

export const NACL_NONCE_BYTES = nacl.box.nonceLength;
export const NACL_PUBLICKEY_BYTES = nacl.box.publicKeyLength;
export const NACL_SECRETKEY_BYTES = nacl.box.secretKeyLength;

export function generateBoxKeyPair(): { publicKey: Uint8Array; secretKey: Uint8Array } {
  const kp = nacl.box.keyPair();
  return { publicKey: kp.publicKey, secretKey: kp.secretKey };
}

export function randomNonce(): Uint8Array {
  return nacl.randomBytes(NACL_NONCE_BYTES);
}

export function boxEncrypt(
  message: Uint8Array,
  nonce: Uint8Array,
  recipientPublicKey: Uint8Array,
  senderSecretKey: Uint8Array,
): Uint8Array {
  return nacl.box(message, nonce, recipientPublicKey, senderSecretKey);
}

export function boxOpen(
  ciphertext: Uint8Array,
  nonce: Uint8Array,
  senderPublicKey: Uint8Array,
  recipientSecretKey: Uint8Array,
): Uint8Array {
  const result = nacl.box.open(ciphertext, nonce, senderPublicKey, recipientSecretKey);
  if (result === null) throw new Error("Authenticated decryption failed");
  return result;
}
