import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";
import { createTestDb } from "@business-suite/core/test-utils";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import { SCANNER_PATHS } from "@business-suite/api";
import { buildServer } from "./app";
import { testClient } from "./test-client";

describe("phone as a till's scanner (HTTP, MariaDB)", () => {
  let db: MysqlDbClient;
  let app: FastifyInstance;

  beforeEach(async () => {
    db = (await createTestDb()) as unknown as MysqlDbClient;
    app = await buildServer({ db, authRateLimit: 1000, webUrl: "https://app.example.pk" });
  });
  afterEach(() => app.close());

  const { post, auth, signUp, pairTill } = testClient(() => app);

  it("a paired till starts a session; the phone, not signed in, sends codes the till receives", async () => {
    const owner = await signUp();
    const till = await pairTill({ device: owner.deviceToken, session: owner.sessionToken }, "Counter 2");
    const started = await post(SCANNER_PATHS.start, {}, auth({ device: till.deviceToken }));
    expect(started.statusCode, started.body).toBe(200);
    const session = started.json();
    expect(session.url).toBe(`https://app.example.pk/#/scan/${session.link}`);

    const hello = await post(SCANNER_PATHS.push, { link: session.link });
    expect([hello.statusCode, hello.json()]).toEqual([200, { tillName: "Counter 2" }]);
    expect((await post(SCANNER_PATHS.push, { link: session.link, code: "8964000123456" })).statusCode).toBe(200);

    const received = await post(SCANNER_PATHS.receive, { id: session.id }, auth({ device: till.deviceToken }));
    expect(received.json()).toEqual({ codes: ["8964000123456"], phoneConnected: true });

    // Another device of the same shop can't read this till's scans.
    const other = await post(SCANNER_PATHS.receive, { id: session.id }, auth({ device: owner.deviceToken }));
    expect(other.json()).toEqual({ ended: true });

    expect((await post(SCANNER_PATHS.stop, { id: session.id }, auth({ device: till.deviceToken }))).statusCode).toBe(200);
    const late = await post(SCANNER_PATHS.push, { link: session.link, code: "1" });
    expect([late.statusCode, late.json().error]).toEqual([400, "This scanner link has ended. Show a new QR code on the till."]);
  });

  it("needs a signed-in device to start or receive, and the right key to send", async () => {
    expect((await post(SCANNER_PATHS.start, {})).statusCode).toBe(401);
    expect((await post(SCANNER_PATHS.receive, { id: "x" })).statusCode).toBe(401);
    const owner = await signUp();
    const session = (await post(SCANNER_PATHS.start, {}, auth({ device: owner.deviceToken }))).json();
    expect((await post(SCANNER_PATHS.push, { link: `${session.id}~not-the-key`, code: "1" })).statusCode).toBe(400);
  });
});
