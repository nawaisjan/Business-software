import { describe, it, expect, beforeEach } from "vitest";
import { businesses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow, updateRow } from "../lib/db";
import { FbrNoAnswer, type FbrSender } from "./send";
import { runFbrTest } from "./scenarios";

const PASSED = JSON.stringify({
  invoiceNumber: "8885801DI1747119701593",
  validationResponse: { statusCode: "00", invoiceStatuses: [{ itemSNo: "1", statusCode: "00" }] },
});

function fakeFbr(answer: { status: number; body: string } | FbrNoAnswer, key: string | null = "sandbox-key") {
  const calls: { env: string; step: string; scenarioId?: string; key: string }[] = [];
  const logs: { saleId: string | null; env: string; outcome: string }[] = [];
  const sender: FbrSender = {
    key: async (_b, env) => (env === "sandbox" ? key : "live-key"),
    call: async (env, step, invoice, k) => {
      calls.push({ env, step, scenarioId: invoice.scenarioId, key: k });
      if (answer instanceof FbrNoAnswer) throw answer;
      return answer;
    },
    log: async (e) => void logs.push({ saleId: e.saleId, env: e.env, outcome: e.outcome }),
  };
  return { sender, calls, logs };
}

describe("running FBR's sandbox tests (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (
      await insertRow(db, businesses, { name: "Wholesale", businessType: "general_store", ntn: "8885801-2", province: "sindh" })
    ).id;
  });

  it("passed: posted once to the sandbox with the sandbox key and the case's id, logged without a bill", async () => {
    const fbr = fakeFbr({ status: 200, body: PASSED });
    expect(await runFbrTest(db, businessId, "SN001", fbr.sender)).toEqual({
      scenario: "SN001",
      outcome: "passed",
      message: null,
      invoiceNumber: "8885801DI1747119701593",
      at: expect.any(Number),
    });
    expect(fbr.calls).toEqual([{ env: "sandbox", step: "post", scenarioId: "SN001", key: "sandbox-key" }]);
    expect(fbr.logs).toEqual([{ saleId: null, env: "sandbox", outcome: "accepted" }]);
  });

  it("refused: FBR's message is shown; FBR down or silent: try again", async () => {
    const refused = JSON.stringify({
      validationResponse: { statusCode: "01", errorCode: "0204", error: "Scenario does not match sale type" },
    });
    expect(await runFbrTest(db, businessId, "SN005", fakeFbr({ status: 200, body: refused }).sender)).toMatchObject({
      outcome: "failed",
      message: "0204: Scenario does not match sale type",
    });
    expect((await runFbrTest(db, businessId, "SN005", fakeFbr({ status: 500, body: "" }).sender)).outcome).toBe("no-answer");
    const silent = fakeFbr(new FbrNoAnswer("FBR took too long to answer.", true));
    expect(await runFbrTest(db, businessId, "SN005", silent.sender)).toMatchObject({
      outcome: "no-answer",
      message: "Couldn't reach FBR: FBR took too long to answer.",
    });
    expect(silent.logs).toEqual([{ saleId: null, env: "sandbox", outcome: "retry" }]);
  });

  it("refused before calling FBR: unknown case, no sandbox key, shop details missing", async () => {
    const fbr = fakeFbr({ status: 200, body: PASSED });
    await expect(runFbrTest(db, businessId, "SN003", fbr.sender)).rejects.toThrow("Unknown FBR test.");
    await expect(runFbrTest(db, businessId, "SN001", fakeFbr({ status: 200, body: PASSED }, null).sender)).rejects.toThrow(
      "Save your FBR sandbox key first.",
    );
    await updateRow(db, businesses, businessId, { ntn: null });
    await expect(runFbrTest(db, businessId, "SN001", fbr.sender)).rejects.toThrow(/NTN/);
    expect(fbr.calls).toEqual([]);
  });
});
