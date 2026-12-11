import { describe, it, expect, beforeEach } from "vitest";
import { createPhoneScanner, TILL_GONE_MS, type PhoneScanner } from "./phone-scanner";

describe("phone as a till's scanner (relay)", () => {
  let time: number;
  let scanner: PhoneScanner;
  const till = { businessId: "shop-1", deviceId: "till-a" };

  beforeEach(() => {
    time = 1_000_000;
    scanner = createPhoneScanner({ webUrl: "https://app.example.pk/", now: () => time, waitMs: 50 });
  });

  it("gives the till a link to show, and passes the phone's codes to it in order", async () => {
    const session = scanner.start(till, "Counter 1");
    expect(session.url).toBe(`https://app.example.pk/#/scan/${session.link}`);
    expect(scanner.push({ link: session.link })).toEqual({ tillName: "Counter 1" });
    scanner.push({ link: session.link, code: " 8964000123456 " });
    scanner.push({ link: session.link, code: "E-000007" });
    expect(await scanner.receive(till, session.id)).toEqual({ codes: ["8964000123456", "E-000007"], phoneConnected: true });
    // Each code is handed over once.
    expect(await scanner.receive(till, session.id)).toEqual({ codes: [], phoneConnected: true });
  });

  it("answers a waiting till as soon as a code arrives, and says when nothing came", async () => {
    const session = scanner.start(till, "Counter 1");
    expect(await scanner.receive(till, session.id)).toEqual({ codes: [], phoneConnected: false });
    const waiting = scanner.receive(till, session.id);
    scanner.push({ link: session.link, code: "123" });
    expect(await waiting).toEqual({ codes: ["123"], phoneConnected: true });
  });

  it("refuses a phone with a wrong or missing key, and codes too long to be barcodes", () => {
    const session = scanner.start(till, "Counter 1");
    const ended = "This scanner link has ended. Show a new QR code on the till.";
    expect(() => scanner.push({ link: `${session.id}~wrong`, code: "1" })).toThrow(ended);
    expect(() => scanner.push({ link: session.id, code: "1" })).toThrow(ended);
    expect(() => scanner.push({ link: undefined, code: "1" })).toThrow(ended);
    expect(() => scanner.push({ link: session.link, code: "x".repeat(129) })).toThrow("too long");
  });

  it("only the till that started a session receives from it or stops it", async () => {
    const session = scanner.start(till, "Counter 1");
    scanner.push({ link: session.link, code: "1" });
    expect(await scanner.receive({ businessId: "shop-1", deviceId: "till-b" }, session.id)).toEqual({ ended: true });
    expect(await scanner.receive({ businessId: "shop-2", deviceId: "till-a" }, session.id)).toEqual({ ended: true });
    scanner.stop({ businessId: "shop-1", deviceId: "till-b" }, session.id);
    expect(await scanner.receive(till, session.id)).toEqual({ codes: ["1"], phoneConnected: true });
  });

  it("ends a session when the till stops it, starts a new one, or stops asking", async () => {
    const first = scanner.start(till, "Counter 1");
    const waiting = scanner.receive(till, first.id);
    scanner.stop(till, first.id);
    expect(await waiting).toEqual({ ended: true });
    expect(() => scanner.push({ link: first.link, code: "1" })).toThrow("ended");

    const second = scanner.start(till, "Counter 1");
    const third = scanner.start(till, "Counter 1");
    expect(() => scanner.push({ link: second.link })).toThrow("ended");
    expect(scanner.push({ link: third.link })).toEqual({ tillName: "Counter 1" });

    time += TILL_GONE_MS;
    expect(() => scanner.push({ link: third.link, code: "1" })).toThrow("ended");
    expect(await scanner.receive(till, third.id)).toEqual({ ended: true });
  });

  it("keeps only the latest 50 codes for a till that isn't asking", async () => {
    const session = scanner.start(till, "Counter 1");
    for (let i = 1; i <= 60; i++) scanner.push({ link: session.link, code: String(i) });
    const answer = await scanner.receive(till, session.id);
    expect("codes" in answer && answer.codes).toEqual(Array.from({ length: 50 }, (_, i) => String(i + 11)));
  });
});
