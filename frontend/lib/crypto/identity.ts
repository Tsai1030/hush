import { chatDb } from "@/lib/storage/db";

import { generateBoxKeyPair } from "./sodium";

export interface DeviceKeyPair {
  publicKey: Uint8Array;
  privateKey: Uint8Array;
}

const IDENTITY_RECORD_ID = "device-identity";

export async function loadOrCreateIdentity(): Promise<DeviceKeyPair> {
  const existing = await loadIdentity();
  if (existing) return existing;

  const kp = generateBoxKeyPair();
  await chatDb().keyMaterial.put({
    id: IDENTITY_RECORD_ID,
    blob: combineKeyPair(kp.publicKey, kp.secretKey),
    created_at: new Date().toISOString(),
  });
  return { publicKey: kp.publicKey, privateKey: kp.secretKey };
}

export async function loadIdentity(): Promise<DeviceKeyPair | null> {
  const row = await chatDb().keyMaterial.get(IDENTITY_RECORD_ID);
  if (!row) return null;
  return splitKeyPair(new Uint8Array(row.blob));
}

export async function clearIdentity(): Promise<void> {
  await chatDb().keyMaterial.delete(IDENTITY_RECORD_ID);
}

function combineKeyPair(pub: Uint8Array, priv: Uint8Array): ArrayBuffer {
  const combined = new Uint8Array(pub.length + priv.length);
  combined.set(pub, 0);
  combined.set(priv, pub.length);
  return combined.buffer.slice(combined.byteOffset, combined.byteOffset + combined.byteLength);
}

function splitKeyPair(combined: Uint8Array): DeviceKeyPair {
  const pubLen = 32; // crypto_box_PUBLICKEYBYTES
  return {
    publicKey: combined.slice(0, pubLen),
    privateKey: combined.slice(pubLen),
  };
}
