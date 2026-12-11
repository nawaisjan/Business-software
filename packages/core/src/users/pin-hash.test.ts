import { describe, it, expect } from "vitest";
import { scryptSync } from "node:crypto";
import { hashPin, verifyPin, hashPassword, verifyPassword } from "./pin-hash";

describe("pin-hash", () => {
  it("verifies a correct PIN against its own hash", async () => {
    expect(await verifyPin("1234", await hashPin("1234"))).toBe(true);
  });

  it("rejects an incorrect PIN", async () => {
    expect(await verifyPin("9999", await hashPin("1234"))).toBe(false);
  });

  it("never stores the PIN itself in the hash output", async () => {
    expect((await hashPin("1234")).split(":")).toHaveLength(2);
  });

  it("produces a different hash each time (random salt) even for the same PIN", async () => {
    expect(await hashPin("1234")).not.toBe(await hashPin("1234"));
  });

  it("rejects a malformed stored hash instead of throwing", async () => {
    expect(await verifyPin("1234", "not-a-real-hash")).toBe(false);
    expect(await verifyPin("1234", "aa:bb")).toBe(false);
  });

  it("still verifies PINs hashed before hashing went async (existing shops)", async () => {
    const salt = "0123456789abcdef0123456789abcdef";
    const legacy = `${salt}:${scryptSync("4321", salt, 64).toString("hex")}`;
    expect(await verifyPin("4321", legacy)).toBe(true);
    expect(await verifyPin("1111", legacy)).toBe(false);
  });
});

describe("password hashing", () => {
  it("verifies the password, rejects others, and records its cost", async () => {
    const hash = await hashPassword("correct horse");
    expect(hash).toMatch(/^scrypt:32768:[0-9a-f]{32}:[0-9a-f]{128}$/);
    expect(await verifyPassword("correct horse", hash)).toBe(true);
    expect(await verifyPassword("correct horsE", hash)).toBe(false);
  });

  it("never accepts a PIN-style or malformed hash as a password hash", async () => {
    expect(await verifyPassword("1234", await hashPin("1234"))).toBe(false);
    expect(await verifyPassword("x", "scrypt:abc:aa:bb")).toBe(false);
  });
});
