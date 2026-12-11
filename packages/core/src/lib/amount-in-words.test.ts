import { describe, expect, it } from "vitest";
import { amountInWords, numberInWords } from "./amount-in-words";

describe("amount in words", () => {
  it("writes whole numbers with lakh and crore", () => {
    expect(numberInWords(0)).toBe("Zero");
    expect(numberInWords(7)).toBe("Seven");
    expect(numberInWords(19)).toBe("Nineteen");
    expect(numberInWords(40)).toBe("Forty");
    expect(numberInWords(105)).toBe("One Hundred Five");
    expect(numberInWords(2390)).toBe("Two Thousand Three Hundred Ninety");
    expect(numberInWords(100_000)).toBe("One Lakh");
    expect(numberInWords(1_250_000)).toBe("Twelve Lakh Fifty Thousand");
    expect(numberInWords(10_000_001)).toBe("One Crore One");
    expect(numberInWords(1_234_567_890)).toBe(
      "One Hundred Twenty Three Crore Forty Five Lakh Sixty Seven Thousand Eight Hundred Ninety",
    );
  });

  it("writes a bill total in rupees and paisa", () => {
    expect(amountInWords(239_050)).toBe("Rupees Two Thousand Three Hundred Ninety and Fifty Paisa Only");
    expect(amountInWords(100)).toBe("Rupees One Only");
    expect(amountInWords(5)).toBe("Rupees Zero and Five Paisa Only");
    expect(amountInWords(0)).toBe("Rupees Zero Only");
    expect(amountInWords(-50_000)).toBe("Rupees Five Hundred Only");
  });
});
