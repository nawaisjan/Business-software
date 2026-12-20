import { describe, expect, it } from "vitest";
import { toBase32 } from "@business-suite/core";
import { checkTotp, newTotpSecret, totpCode, totpStep } from "./totp";

const RFC_SECRET = toBase32(Buffer.from("12345678901234567890"));

describe("phone app codes", () => {
  // RFC 6238, appendix B (SHA-1), last six digits.
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1234567890, "005924"],
    [20000000000, "353130"],
  ])("at %i s the code is %s", (seconds, code) => expect(totpCode(RFC_SECRET, totpStep(seconds * 1000))).toBe(code));

  it("takes the code of now and one step either side, once, and nothing else", () => {
    const secret = newTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    const now = 1_800_000_000_000;
    const step = totpStep(now);
    for (const near of [step - 1, step, step + 1]) expect(checkTotp(secret, totpCode(secret, near), 0, now)).toBe(near);
    expect(checkTotp(secret, totpCode(secret, step - 2), 0, now)).toBeNull();
    expect(checkTotp(secret, totpCode(secret, step), step, now)).toBeNull();
    for (const wrong of ["", "12345", "abcdef", "1234567"]) expect(checkTotp(secret, wrong, 0, now)).toBeNull();
  });
});
