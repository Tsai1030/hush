import { describe, expect, it } from "vitest";

import { aesGcmEncryptWithNonce, aesGcmOpen, aesGcmSeal } from "./aes-gcm";

function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(n));
}

function utf8(s: string): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder().encode(s);
  const out = new Uint8Array(enc.byteLength);
  out.set(enc);
  return out;
}

describe("aesGcmSeal / aesGcmOpen", () => {
  it("round-trips arbitrary plaintext", async () => {
    const key = randomBytes(32);
    const plaintext = utf8("the quick brown fox jumps over the lazy dog");
    const sealed = await aesGcmSeal(key, plaintext);
    const opened = await aesGcmOpen(key, sealed);
    expect(new TextDecoder().decode(opened)).toEqual(
      "the quick brown fox jumps over the lazy dog",
    );
  });

  it("produces different ciphertext on every call (random IV)", async () => {
    const key = randomBytes(32);
    const plaintext = utf8("same input");
    const a = await aesGcmSeal(key, plaintext);
    const b = await aesGcmSeal(key, plaintext);
    expect(Buffer.from(a).toString("hex")).not.toEqual(Buffer.from(b).toString("hex"));
  });

  it("fails to open with the wrong key", async () => {
    const plaintext = utf8("secret");
    const sealed = await aesGcmSeal(randomBytes(32), plaintext);
    await expect(aesGcmOpen(randomBytes(32), sealed)).rejects.toThrow();
  });

  it("rejects ciphertext when AAD differs from sealing AAD", async () => {
    const key = randomBytes(32);
    const plaintext = utf8("with aad");
    const sealed = await aesGcmSeal(key, plaintext, utf8("scope-a"));
    await expect(aesGcmOpen(key, sealed, utf8("scope-b"))).rejects.toThrow();
  });

  it("opens with matching AAD", async () => {
    const key = randomBytes(32);
    const plaintext = utf8("with aad");
    const sealed = await aesGcmSeal(key, plaintext, utf8("scope-a"));
    const opened = await aesGcmOpen(key, sealed, utf8("scope-a"));
    expect(new TextDecoder().decode(opened)).toEqual("with aad");
  });
});

describe("aesGcmEncryptWithNonce", () => {
  it("round-trips when caller manages key + nonce", async () => {
    const key = randomBytes(32);
    const nonce = randomBytes(12);
    const plaintext = utf8("explicit nonce");
    const ct = await aesGcmEncryptWithNonce(key, nonce, plaintext);
    const { aesGcmDecryptWithNonce } = await import("./aes-gcm");
    const pt = await aesGcmDecryptWithNonce(key, nonce, ct);
    expect(new TextDecoder().decode(pt)).toEqual("explicit nonce");
  });

  it("AAD mismatch fails", async () => {
    const key = randomBytes(32);
    const nonce = randomBytes(12);
    const plaintext = utf8("data");
    const ct = await aesGcmEncryptWithNonce(key, nonce, plaintext, utf8("AAD-1"));
    const { aesGcmDecryptWithNonce } = await import("./aes-gcm");
    await expect(aesGcmDecryptWithNonce(key, nonce, ct, utf8("AAD-2"))).rejects.toThrow();
  });
});
