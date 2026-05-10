import { chatDb, type PinnedDevice } from "@/lib/storage/db";

export type DeviceTrustResult =
  | { status: "first-seen" }
  | { status: "matches" }
  | { status: "rotated"; previous_public_key: string; first_seen: string };

/**
 * Check the device's public key against a pinned record. On first encounter,
 * store the key. On match, return ok. On mismatch, surface a "rotated" warning
 * — the caller decides whether to accept or refuse the message.
 */
export async function recordOrCheckDeviceKey(
  deviceId: string,
  userId: string,
  publicKey: string,
): Promise<DeviceTrustResult> {
  const db = chatDb();
  const existing = await db.pinnedDevices.get(deviceId);
  const now = new Date().toISOString();

  if (!existing) {
    const fresh: PinnedDevice = {
      device_id: deviceId,
      user_id: userId,
      public_key: publicKey,
      first_seen: now,
      rotated_at: null,
    };
    await db.pinnedDevices.put(fresh);
    return { status: "first-seen" };
  }

  if (existing.public_key === publicKey && existing.user_id === userId) {
    return { status: "matches" };
  }

  return {
    status: "rotated",
    previous_public_key: existing.public_key,
    first_seen: existing.first_seen,
  };
}

/**
 * Force-overwrite the pin (user explicitly accepted a key rotation).
 */
export async function acceptDeviceKeyRotation(
  deviceId: string,
  userId: string,
  publicKey: string,
): Promise<void> {
  const now = new Date().toISOString();
  await chatDb().pinnedDevices.put({
    device_id: deviceId,
    user_id: userId,
    public_key: publicKey,
    first_seen: now,
    rotated_at: now,
  });
}
