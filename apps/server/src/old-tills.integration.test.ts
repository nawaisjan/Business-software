import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";
import { createTestDb } from "@business-suite/core/test-utils";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import { APP_VERSION_HEADER, AUTH_PATHS, BATCHES_APP_VERSION } from "@business-suite/api";
import { buildServer } from "./app";
import { testClient } from "./test-client";

describe("batches only once every till has the new app (HTTP, MariaDB)", () => {
  let db: MysqlDbClient;
  let app: FastifyInstance;

  beforeEach(async () => {
    db = (await createTestDb()) as unknown as MysqlDbClient;
    app = await buildServer({ db, authRateLimit: 1000 });
  });
  afterEach(() => app.close());

  const { post, auth, api, signUp, pairTill } = testClient(() => app);
  const says = (token: string, version: string) =>
    post(AUTH_PATHS.oldTills, {}, { ...auth({ device: token }), [APP_VERSION_HEADER]: version });

  it("refuses while a till runs an older app, names it, and allows once it is updated", async () => {
    const owner = await signUp();
    const o = { device: owner.deviceToken, session: owner.sessionToken };
    const counter = await pairTill(o, "Counter 2");
    const back = await pairTill(o, "Back office");

    // Tills that never said their version are old; the owner's browser doesn't count.
    expect((await post(AUTH_PATHS.oldTills, {}, auth({ device: owner.deviceToken }))).json()).toEqual([
      "Back office",
      "Counter 2",
    ]);
    const refused = await api("settingsUpdateStock", [{ trackBatches: true }], o);
    expect([refused.statusCode, refused.json().error]).toEqual([
      400,
      "Update the app on these computers first: Back office, Counter 2.",
    ]);

    expect((await says(counter.deviceToken, "0.8.0")).json()).toEqual(["Back office", "Counter 2"]);
    expect((await says(counter.deviceToken, BATCHES_APP_VERSION)).json()).toEqual(["Back office"]);
    expect((await says(back.deviceToken, "0.10.0")).json()).toEqual([]);

    const turned = await api("settingsUpdateStock", [{ trackBatches: true }], o);
    expect([turned.statusCode, turned.json().result.trackBatches]).toEqual([200, true]);
    // Turning it off, or other stock switches, never ask.
    await says(back.deviceToken, "0.7.2");
    expect((await api("settingsUpdateStock", [{ stopSaleBelowZero: true }], o)).statusCode).toBe(200);
    expect((await api("settingsUpdateStock", [{ trackBatches: false }], o)).statusCode).toBe(200);
  });

  it("needs a signed-in device", async () => {
    expect((await post(AUTH_PATHS.oldTills, {})).statusCode).toBe(401);
  });
});
