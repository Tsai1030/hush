import { describe, expect, it } from "vitest";

import { decryptFile, encryptFile } from "./file-cipher";

function utf8(s: string): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder().encode(s);
  const out = new Uint8Array(enc.byteLength);
  out.set(enc);
  return out;
}

const CONV_A = "00000000-0000-0000-0000-000000000aaa";
const CONV_B = "00000000-0000-0000-0000-000000000bbb";
const OBJ_X = "00000000-0000-0000-0000-000000000xxx";
const OBJ_Y = "00000000-0000-0000-0000-000000000yyy";

describe("encryptFile / decryptFile", () => {
  it("round-trips the original bytes when AAD matches", async () => {
    const plaintext = utf8("the file contents");
    const enc = await encryptFile(plaintext, CONV_A, OBJ_X);
    const opened = await decryptFile(enc.ciphertext, enc.key, enc.nonce, CONV_A, OBJ_X);
    expect(new TextDecoder().decode(opened)).toEqual("the file contents");
  });

  it("refuses to decrypt when conversation_id was substituted (AAD mismatch)", async () => {
    const enc = await encryptFile(utf8("attack target"), CONV_A, OBJ_X);
    await expect(
      decryptFile(enc.ciphertext, enc.key, enc.nonce, CONV_B, OBJ_X),
    ).rejects.toThrow();
  });

  it("refuses to decrypt when object_id was substituted (AAD mismatch)", async () => {
    const enc = await encryptFile(utf8("attack target"), CONV_A, OBJ_X);
    await expect(
      decryptFile(enc.ciphertext, enc.key, enc.nonce, CONV_A, OBJ_Y),
    ).rejects.toThrow();
  });

  it("ciphertext length is plaintext length + 16 (auth tag)", async () => {
    const plaintext = utf8("some payload");
    const enc = await encryptFile(plaintext, CONV_A, OBJ_X);
    expect(enc.ciphertext.byteLength).toEqual(plaintext.byteLength + 16);
  });

  it("uses fresh keys per upload", async () => {
    const a = await encryptFile(utf8("x"), CONV_A, OBJ_X);
    const b = await encryptFile(utf8("x"), CONV_A, OBJ_X);
    expect(Buffer.from(a.key).toString("hex")).not.toEqual(Buffer.from(b.key).toString("hex"));
  });
});
