import { describe, it, expect } from "vitest";
import { hashPin, verifyPin } from "./pin-hash";

describe("pin-hash", () => {
  it("verifies a correct PIN against its own hash", () => {
    const hash = hashPin("1234");
    expect(verifyPin("1234", hash)).toBe(true);
  });

  it("rejects an incorrect PIN", () => {
    const hash = hashPin("1234");
    expect(verifyPin("9999", hash)).toBe(false);
  });

  it("never stores the PIN itself in the hash output", () => {
    const hash = hashPin("1234");
    expect(hash).not.toContain("1234");
  });

  it("produces a different hash each time (random salt) even for the same PIN", () => {
    expect(hashPin("1234")).not.toBe(hashPin("1234"));
  });

  it("rejects a malformed stored hash instead of throwing", () => {
    expect(verifyPin("1234", "not-a-real-hash")).toBe(false);
  });
});
