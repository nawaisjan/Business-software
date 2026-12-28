import { describe, it, expect } from "vitest";
import { expiryState, formatExpiry, parseExpiry } from "./expiry";

describe("expiry months", () => {
  it("reads the month as printed and keeps its last day", () => {
    expect(parseExpiry("08/27")).toBe(Date.UTC(2027, 7, 31));
    expect(parseExpiry(" 2/2028 ")).toBe(Date.UTC(2028, 1, 29)); // a leap year
    expect(parseExpiry("12-26")).toBe(Date.UTC(2026, 11, 31));
    expect(parseExpiry("04.2030")).toBe(Date.UTC(2030, 3, 30));
  });

  it("an empty box is no expiry; anything else it can't read is refused", () => {
    expect(parseExpiry("  ")).toBeNull();
    for (const bad of ["13/27", "0/27", "08/7", "Aug 27", "08/27/2027", "08/1999"]) expect(parseExpiry(bad)).toBeUndefined();
  });

  it("shows it back the way it is typed", () => {
    expect(formatExpiry(Date.UTC(2027, 7, 31))).toBe("08/2027");
    expect(parseExpiry(formatExpiry(Date.UTC(2031, 0, 31)))).toBe(Date.UTC(2031, 0, 31));
  });

  it("stock is good through its last day, and 'soon' within 90 days", () => {
    const aug = Date.UTC(2027, 7, 31);
    expect(expiryState(aug, Date.UTC(2027, 7, 31, 23, 59))).toBe("soon");
    expect(expiryState(aug, Date.UTC(2027, 8, 1))).toBe("expired");
    expect(expiryState(aug, Date.UTC(2027, 5, 3))).toBe("soon"); // 90 days before it ends (1 Sep)
    expect(expiryState(aug, Date.UTC(2027, 5, 2, 23, 59))).toBe("ok");
    expect(expiryState(null, Date.now())).toBeNull();
  });
});
