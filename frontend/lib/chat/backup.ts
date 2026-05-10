import { authApi } from "@/lib/api/auth";
import { exportAllForBackup, restoreFromBackup } from "@/lib/chat/persistence";
import { getRecoveryKey, setRecoveryKey } from "@/lib/chat/recovery-key";
import { aesGcmOpen, aesGcmSeal } from "@/lib/crypto/aes-gcm";
import { base64ToBytes, bytesToBase64 } from "@/lib/crypto/encoding";
import {
  RECOVERY_KDF_PARAMS,
  decryptVerifier,
  deriveRecoveryKey,
  type RecoveryKdfParams,
} from "@/lib/crypto/recovery";
import type { StoredMessage } from "@/lib/storage/db";

const BACKUP_VERSION = 1;

interface BackupPayload {
  version: number;
  exported_at: string;
  messages: StoredMessage[];
}

export async function uploadBackup(accessToken: string): Promise<boolean> {
  const key = getRecoveryKey();
  if (!key) return false;

  const messages = await exportAllForBackup();
  const payload: BackupPayload = {
    version: BACKUP_VERSION,
    exported_at: new Date().toISOString(),
    messages,
  };

  const plaintext = encodeUtf8(JSON.stringify(payload));
  const blob = await aesGcmSeal(key, plaintext);

  await authApi.updateRecoveryBlob(accessToken, bytesToBase64(blob));
  return true;
}

export class WrongPhraseError extends Error {}
export class NoBackupError extends Error {}

export async function restoreFromPhrase(
  accessToken: string,
  phrase: string,
  userId: string,
): Promise<{ messageCount: number; backupExists: boolean }> {
  const payload = await authApi.fetchRecovery(accessToken);

  const params = clampKdfParams(payload.kdf_params as Partial<RecoveryKdfParams>);
  const salt = base64ToBytes(payload.kdf_salt);
  const key = await deriveRecoveryKey(phrase, salt, params);

  // Validate phrase by decrypting the verifier.
  try {
    await decryptVerifier(key, base64ToBytes(payload.verifier));
  } catch {
    throw new WrongPhraseError("輸入的恢復短語不正確");
  }

  setRecoveryKey(key);

  if (!payload.encrypted_blob) {
    return { messageCount: 0, backupExists: false };
  }

  const ciphertext = base64ToBytes(payload.encrypted_blob);
  const plaintextBytes = await aesGcmOpen(key, ciphertext);
  const json = new TextDecoder().decode(plaintextBytes);
  const decoded: BackupPayload = JSON.parse(json);
  if (decoded.version !== BACKUP_VERSION) {
    throw new Error(`不支援的備份版本：${decoded.version}`);
  }

  const messages = (decoded.messages ?? []).filter((m) => m && m.id);
  if (messages.length > 0) {
    await restoreFromBackup(messages);
  }

  void userId;
  return { messageCount: messages.length, backupExists: true };
}

/**
 * Reject server-supplied KDF params that are weaker than our pinned baseline.
 * A malicious server could otherwise return iterations:1, memory:8 KiB to make
 * the encrypted recovery blob trivially brute-forceable if exfiltrated.
 */
export function clampKdfParams(server: Partial<RecoveryKdfParams> | null | undefined): RecoveryKdfParams {
  if (!server) return RECOVERY_KDF_PARAMS;
  if (server.algorithm !== undefined && server.algorithm !== RECOVERY_KDF_PARAMS.algorithm) {
    throw new Error(`不支援的 KDF 演算法：${server.algorithm}`);
  }
  return {
    algorithm: RECOVERY_KDF_PARAMS.algorithm,
    memory_kib: Math.max(server.memory_kib ?? 0, RECOVERY_KDF_PARAMS.memory_kib),
    iterations: Math.max(server.iterations ?? 0, RECOVERY_KDF_PARAMS.iterations),
    parallelism: server.parallelism ?? RECOVERY_KDF_PARAMS.parallelism,
    key_length: RECOVERY_KDF_PARAMS.key_length,
  };
}

function encodeUtf8(text: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(text);
  const out = new Uint8Array(encoded.byteLength);
  out.set(encoded);
  return out;
}
