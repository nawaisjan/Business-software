import { describe, it, expect } from "vitest";
import { formatMoney } from "@business-suite/types";

describe("formatMoney", () => {
  it("always shows two decimals, with thousands separators", () => {
    expect(formatMoney(0)).toBe("Rs 0.00");
    expect(formatMoney(5)).toBe("Rs 0.05");
    expect(formatMoney(1250)).toBe("Rs 12.50");
    expect(formatMoney(5713550)).toBe("Rs 57,135.50");
    expect(formatMoney(100000000)).toBe("Rs 1,000,000.00");
  });

  it("whole: no decimals, for cash note buttons", () => {
    expect(formatMoney(100000, { whole: true })).toBe("Rs 1,000");
  });
});
