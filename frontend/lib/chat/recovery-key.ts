/**
 * Holds the user's derived recovery key in memory for the lifetime of the
 * session. Used to encrypt periodic message backups uploaded to the server,
 * and to decrypt the backup on a new device after the user re-enters their
 * recovery phrase.
 *
 * The key is intentionally NOT persisted — losing it on reload is fine, the
 * user just won't push backups again until they enter the phrase, which is
 * exactly the security tradeoff we want.
 */

let _key: Uint8Array<ArrayBuffer> | null = null;

export function setRecoveryKey(key: Uint8Array<ArrayBuffer>): void {
  _key = key;
}

export function getRecoveryKey(): Uint8Array<ArrayBuffer> | null {
  return _key;
}

export function clearRecoveryKey(): void {
  _key = null;
}
