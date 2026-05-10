import { describe, expect, it } from "vitest";

import { RECOVERY_KDF_PARAMS } from "@/lib/crypto/recovery";

import { clampKdfParams } from "./backup";

describe("clampKdfParams", () => {
  it("returns pinned defaults when server provides nothing", () => {
    expect(clampKdfParams(null)).toEqual(RECOVERY_KDF_PARAMS);
    expect(clampKdfParams(undefined)).toEqual(RECOVERY_KDF_PARAMS);
  });

  it("upgrades server-supplied weaker iterations/memory to baseline", () => {
    const out = clampKdfParams({ memory_kib: 8, iterations: 1 });
    expect(out.memory_kib).toEqual(RECOVERY_KDF_PARAMS.memory_kib);
    expect(out.iterations).toEqual(RECOVERY_KDF_PARAMS.iterations);
  });

  it("preserves stronger server params (forward-compatible)", () => {
    const out = clampKdfParams({
      memory_kib: RECOVERY_KDF_PARAMS.memory_kib * 2,
      iterations: RECOVERY_KDF_PARAMS.iterations + 5,
    });
    expect(out.memory_kib).toEqual(RECOVERY_KDF_PARAMS.memory_kib * 2);
    expect(out.iterations).toEqual(RECOVERY_KDF_PARAMS.iterations + 5);
  });

  it("never trusts server-supplied key_length (always pinned)", () => {
    const out = clampKdfParams({ key_length: 999 } as never);
    expect(out.key_length).toEqual(RECOVERY_KDF_PARAMS.key_length);
  });

  it("rejects unsupported KDF algorithms", () => {
    expect(() =>
      clampKdfParams({ algorithm: "scrypt" as never }),
    ).toThrow(/不支援的 KDF 演算法/);
  });

  it("accepts the pinned algorithm", () => {
    expect(() => clampKdfParams({ algorithm: "argon2id" })).not.toThrow();
  });
});
