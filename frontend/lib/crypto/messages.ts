import {
  NACL_NONCE_BYTES,
  boxEncrypt,
  boxOpen,
  randomNonce,
} from "./sodium";

export function encryptForDevice(
  myPrivateKey: Uint8Array,
  recipientPublicKey: Uint8Array,
  plaintext: Uint8Array,
): Uint8Array {
  const nonce = randomNonce();
  const ciphertext = boxEncrypt(plaintext, nonce, recipientPublicKey, myPrivateKey);
  const out = new Uint8Array(nonce.length + ciphertext.length);
  out.set(nonce, 0);
  out.set(ciphertext, nonce.length);
  return out;
}

export function decryptFromDevice(
  myPrivateKey: Uint8Array,
  senderPublicKey: Uint8Array,
  envelope: Uint8Array,
): Uint8Array {
  const nonce = envelope.slice(0, NACL_NONCE_BYTES);
  const ciphertext = envelope.slice(NACL_NONCE_BYTES);
  return boxOpen(ciphertext, nonce, senderPublicKey, myPrivateKey);
}

const _encoder = new TextEncoder();
const _decoder = new TextDecoder();

export function encodeText(plaintext: string): Uint8Array {
  return _encoder.encode(plaintext);
}

export function decodeText(bytes: Uint8Array): string {
  return _decoder.decode(bytes);
}
