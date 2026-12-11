import { describe, it, expect } from "vitest";
import { toWhatsAppNumber } from "./whatsapp-number";

describe("toWhatsAppNumber", () => {
  it("turns every common Pakistani mobile format into 92…", async () => {
    for (const p of ["0300 1234567", "0300-1234567", "03001234567", "3001234567", "+92 300 1234567", "0092 300 1234567", "923001234567"]) {
      expect(toWhatsAppNumber(p)).toBe("923001234567");
    }
  });
  it("keeps other countries only when written with their code", async () => {
    expect(toWhatsAppNumber("+971 50 123 4567")).toBe("971501234567");
    expect(toWhatsAppNumber("00971501234567")).toBe("971501234567");
  });
  it("rejects landlines, short numbers and blanks", async () => {
    for (const p of ["042-111", "042 35761234", "12345", "", null, undefined, "+92 42 35761234"]) {
      expect(toWhatsAppNumber(p)).toBeNull();
    }
  });
});
