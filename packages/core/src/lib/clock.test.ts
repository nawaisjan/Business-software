import { afterEach, describe, expect, it } from "vitest";
import { CLOCK_WRONG_MS, clockIsWrong, clockOffset, heardServerTime, now, onClockChange, setClock } from "@business-suite/types";

/** The server's Date header for a time this far from this computer's clock (whole seconds, as servers send it). */
const header = (fromHere: number, receivedAt: number) => new Date(receivedAt + fromHere).toUTCString();
const YEAR = 365 * 86_400_000;

describe("clock (wrong computer clock)", () => {
  afterEach(() => setClock(0, false));

  it("is the computer's clock until the server answers", () => {
    expect(clockOffset()).toBe(0);
    expect(clockIsWrong()).toBe(false);
    expect(Math.abs(now() - Date.now())).toBeLessThan(50);
  });

  it("follows the server when the computer is far behind or ahead", () => {
    const at = Date.now();
    heardServerTime(header(2 * YEAR, at), at);
    expect(clockOffset()).toBeGreaterThan(2 * YEAR - 2_000);
    expect(clockIsWrong()).toBe(true);
    expect(now() - Date.now()).toBeGreaterThan(2 * YEAR - 2_000);

    heardServerTime(header(-YEAR, at), at);
    expect(clockOffset()).toBeLessThan(-YEAR + 2_000);
    expect(clockOffset()).toBeGreaterThan(-YEAR - 2_000);
  });

  it("counts a small difference as right", () => {
    const at = Date.now();
    heardServerTime(header(CLOCK_WRONG_MS - 5_000, at), at);
    expect(clockOffset()).toBe(0);
    expect(clockIsWrong()).toBe(false);
  });

  it("keeps a learned difference steady against the header's whole seconds", () => {
    const at = Date.now();
    heardServerTime(header(YEAR, at), at);
    const first = clockOffset();
    heardServerTime(header(YEAR + 1_500, at), at);
    expect(clockOffset()).toBe(first);
  });

  it("goes back to 0 once the computer's clock is fixed", () => {
    const at = Date.now();
    heardServerTime(header(YEAR, at), at);
    heardServerTime(header(0, at), at);
    expect(clockOffset()).toBe(0);
    expect(clockIsWrong()).toBe(false);
  });

  it("clears an offline 'went back' warning once the server answers", () => {
    setClock(0, true);
    expect(clockIsWrong()).toBe(true);
    const at = Date.now();
    heardServerTime(header(0, at), at);
    expect(clockIsWrong()).toBe(false);
  });

  it("ignores a missing or unreadable Date header", () => {
    setClock(YEAR, false);
    heardServerTime(null);
    heardServerTime("not a date");
    expect(clockOffset()).toBe(YEAR);
  });

  it("tells listeners only when something changed", () => {
    let calls = 0;
    const stop = onClockChange(() => calls++);
    setClock(YEAR, false);
    setClock(YEAR, false);
    setClock(0, false);
    stop();
    setClock(YEAR, false);
    expect(calls).toBe(2);
  });
});
