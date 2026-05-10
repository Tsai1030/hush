import { describe, expect, it } from "vitest";

import {
  RECOVERY_KDF_PARAMS,
  decryptVerifier,
  deriveRecoveryKey,
  encryptVerifier,
  generateRecoveryPhrase,
  generateRecoverySalt,
  isValidRecoveryPhrase,
} from "./recovery";

function utf8(s: string): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder().encode(s);
  const out = new Uint8Array(enc.byteLength);
  out.set(enc);
  return out;
}

describe("generateRecoveryPhrase", () => {
  it("produces a valid 24-word BIP-39 phrase", () => {
    const phrase = generateRecoveryPhrase();
    expect(phrase.split(" ").length).toEqual(24);
    expect(isValidRecoveryPhrase(phrase)).toBe(true);
  });

  it("rejects garbage phrases", () => {
    expect(isValidRecoveryPhrase("not a real phrase")).toBe(false);
    expect(isValidRecoveryPhrase("")).toBe(false);
  });
});

describe("deriveRecoveryKey", () => {
  // Use a low-cost params override so tests don't take 1-2 s each.
  const fastParams = {
    ...RECOVERY_KDF_PARAMS,
    memory_kib: 8,
    iterations: 1,
  };

  it("is deterministic given the same phrase + salt + params", async () => {
    const salt = generateRecoverySalt();
    const phrase = generateRecoveryPhrase();
    const k1 = await deriveRecoveryKey(phrase, salt, fastParams);
    const k2 = await deriveRecoveryKey(phrase, salt, fastParams);
    expect(Buffer.from(k1).toString("hex")).toEqual(Buffer.from(k2).toString("hex"));
  });

  it("produces a different key for a different salt", async () => {
    const phrase = generateRecoveryPhrase();
    const k1 = await deriveRecoveryKey(phrase, generateRecoverySalt(), fastParams);
    const k2 = await deriveRecoveryKey(phrase, generateRecoverySalt(), fastParams);
    expect(Buffer.from(k1).toString("hex")).not.toEqual(Buffer.from(k2).toString("hex"));
  });

  it("produces a 32-byte output", async () => {
    const key = await deriveRecoveryKey(
      generateRecoveryPhrase(),
      generateRecoverySalt(),
      fastParams,
    );
    expect(key.byteLength).toEqual(32);
  });
});

describe("encryptVerifier / decryptVerifier", () => {
  it("round-trips when key matches", async () => {
    const recoveryKey = crypto.getRandomValues(new Uint8Array(32));
    const plaintext = utf8("verifier-data");
    const sealed = await encryptVerifier(recoveryKey, plaintext);
    const opened = await decryptVerifier(recoveryKey, sealed);
    expect(new TextDecoder().decode(opened)).toEqual("verifier-data");
  });

  it("rejects when key differs (the wrong-phrase case)", async () => {
    const goodKey = crypto.getRandomValues(new Uint8Array(32));
    const wrongKey = crypto.getRandomValues(new Uint8Array(32));
    const sealed = await encryptVerifier(goodKey, utf8("verifier"));
    await expect(decryptVerifier(wrongKey, sealed)).rejects.toThrow();
  });
});
