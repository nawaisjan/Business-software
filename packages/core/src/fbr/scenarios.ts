import type { DbClient } from "@business-suite/db";
import { FBR_TEST_SCENARIOS, type FbrTestResult, type FbrTestScenario } from "../validation/fbr.schema";
import { buildFbrInvoice, readFbrResponse, type FbrBill, type FbrBillLine, type FbrParty } from "./payload";
import { FbrNoAnswer, fbrProblemText, loadFbrSeller, type FbrSender } from "./send";

/**
 * FBR's sandbox test cases (PRAL "DI Scenarios for Sandbox Testing" v1.11), made by the same bill
 * builder as real bills: passing them shows FBR our bills are right, then FBR gives the
 * production key. The shop is the seller; the buyer and goods are FBR's sample ones.
 */

/** FBR's sample registered buyer. */
const SAMPLE_BUYER: FbrParty = {
  name: "FERTILIZER MANUFAC IRS NEW",
  taxId: "2046004",
  strn: "2046004",
  province: "sindh",
  address: "Karachi",
};

const line = (overrides: Partial<FbrBillLine>): FbrBillLine => ({
  name: "Test item",
  hsCode: "0101.2100",
  uom: null,
  qty: 1,
  taxable: 100_000,
  tax: 18_000,
  furtherTax: 0,
  discount: 0,
  taxRate: 1800,
  taxKind: "charged",
  ...overrides,
});

const standard = line({});
const reduced = (serial: string) =>
  line({
    hsCode: "0102.2930",
    tax: 1_000,
    taxRate: 100,
    saleType: "Goods at Reduced Rate",
    sroScheduleNo: "EIGHTH SCHEDULE Table 1",
    sroItemSerialNo: serial,
  });
const thirdSchedule = line({ taxKind: "paid_before" });

const CASES: Record<FbrTestScenario, { buyer: FbrParty | null; line: FbrBillLine }> = {
  /** Standard rate goods to a registered buyer. */
  SN001: { buyer: SAMPLE_BUYER, line: standard },
  /** Standard rate goods to an unregistered buyer. */
  SN002: { buyer: null, line: standard },
  /** Reduced rate goods (Eighth Schedule). */
  SN005: { buyer: SAMPLE_BUYER, line: reduced("82") },
  /** Exempt goods (Sixth Schedule). */
  SN006: {
    buyer: SAMPLE_BUYER,
    line: line({
      hsCode: "0102.2930",
      tax: 0,
      taxRate: null,
      taxKind: "exempt",
      sroScheduleNo: "6th Schd Table I",
      sroItemSerialNo: "100",
    }),
  },
  /** Zero-rated goods (Fifth Schedule). */
  SN007: { buyer: SAMPLE_BUYER, line: line({ tax: 0, taxRate: 0, sroScheduleNo: "327(I)/2008", sroItemSerialNo: "1" }) },
  /** 3rd Schedule goods (tax on the printed retail price). */
  SN008: { buyer: SAMPLE_BUYER, line: thirdSchedule },
  /** A retailer: standard rate goods to end consumers. */
  SN026: { buyer: SAMPLE_BUYER, line: standard },
  /** A retailer: 3rd Schedule goods to end consumers. */
  SN027: { buyer: SAMPLE_BUYER, line: thirdSchedule },
  /** A retailer: reduced rate goods to end consumers. */
  SN028: { buyer: SAMPLE_BUYER, line: reduced("70") },
};

/** The test case as a bill from this shop, dated `date`. */
export function fbrTestBill(scenario: FbrTestScenario, seller: FbrParty, date = Date.now()): FbrBill {
  const { buyer, line } = CASES[scenario];
  return { date, seller, buyer, lines: [line] };
}

/**
 * Sends one test case to FBR's sandbox with the shop's sandbox key, and says how it went. Shop
 * details FBR needs (NTN, province) are checked first; every call is logged like a real bill's.
 */
export async function runFbrTest(
  db: DbClient,
  businessId: string,
  rawScenario: unknown,
  sender: FbrSender,
): Promise<FbrTestResult> {
  if (!FBR_TEST_SCENARIOS.includes(rawScenario as FbrTestScenario)) throw new Error("Unknown FBR test.");
  const scenario = rawScenario as FbrTestScenario;
  const { invoice, problems } = buildFbrInvoice(fbrTestBill(scenario, await loadFbrSeller(db, businessId)), {
    env: "sandbox",
    scenarioId: scenario,
  });
  if (problems.length) throw new Error(problems.map(fbrProblemText).join("\n"));
  const key = await sender.key(businessId, "sandbox");
  if (!key) throw new Error("Save your FBR sandbox key first.");

  const log = (httpStatus: number | null, response: string | null, outcome: string) =>
    sender.log({ businessId, saleId: null, env: "sandbox", step: "post", request: invoice, httpStatus, response, outcome });
  try {
    const { status, body } = await sender.call("sandbox", "post", invoice, key);
    await log(status, body, readFbrResponse(status, body).kind);
    return fbrTestResultOf(scenario, status, body, Date.now());
  } catch (error) {
    if (!(error instanceof FbrNoAnswer)) throw error;
    await log(null, error.message, "retry");
    return fbrTestResultOf(scenario, null, error.message, Date.now());
  }
}

/** A test's result from FBR's answer (or, with no HTTP status, why none came), as logged. */
export function fbrTestResultOf(
  scenario: FbrTestScenario,
  httpStatus: number | null,
  response: string,
  at: number,
): FbrTestResult {
  if (httpStatus == null)
    return { scenario, outcome: "no-answer", message: `Couldn't reach FBR: ${response}`, invoiceNumber: null, at };
  const outcome = readFbrResponse(httpStatus, response);
  return outcome.kind === "accepted"
    ? { scenario, outcome: "passed", message: null, invoiceNumber: outcome.invoiceNumber, at }
    : { scenario, outcome: outcome.kind === "retry" ? "no-answer" : "failed", message: outcome.message, invoiceNumber: null, at };
}
