import { describe, it, expect } from "vitest";
import { FBR_TEST_SCENARIOS } from "../validation/fbr.schema";
import { buildFbrInvoice, type FbrParty } from "./payload";
import { fbrTestBill } from "./scenarios";

const SHOP: FbrParty = {
  name: "Al-Karam Traders",
  taxId: "8885801-2",
  strn: "3277876175852",
  province: "punjab",
  address: "Lahore",
};
const build = (id: (typeof FBR_TEST_SCENARIOS)[number]) =>
  buildFbrInvoice(fbrTestBill(id, SHOP), { env: "sandbox", scenarioId: id });

describe("FBR sandbox test cases", () => {
  it("every case is a complete bill from this shop, marked with its case", () => {
    for (const id of FBR_TEST_SCENARIOS) {
      const { invoice, problems } = build(id);
      expect(problems, id).toEqual([]);
      expect(invoice).toMatchObject({
        scenarioId: id,
        sellerNTNCNIC: "8885801",
        sellerProvince: "PUNJAB",
        sellerBusinessName: "Al-Karam Traders",
      });
    }
  });

  it("each case carries FBR's sale type, rate and schedule details", () => {
    const item = (id: (typeof FBR_TEST_SCENARIOS)[number]) => build(id).invoice.items[0]!;
    expect(build("SN001").invoice.buyerRegistrationType).toBe("Registered");
    expect(build("SN002").invoice).toMatchObject({ buyerRegistrationType: "Unregistered", buyerNTNCNIC: "" });
    expect(item("SN001")).toMatchObject({
      saleType: "Goods at standard rate (default)",
      rate: "18%",
      valueSalesExcludingST: 1000,
      salesTaxApplicable: 180,
    });
    expect(item("SN005")).toMatchObject({
      saleType: "Goods at Reduced Rate",
      rate: "1%",
      sroScheduleNo: "EIGHTH SCHEDULE Table 1",
      sroItemSerialNo: "82",
    });
    expect(item("SN006")).toMatchObject({
      saleType: "Exempt goods",
      rate: "Exempt",
      salesTaxApplicable: 0,
      sroItemSerialNo: "100",
    });
    expect(item("SN007")).toMatchObject({ saleType: "Goods at zero-rate", rate: "0%", sroScheduleNo: "327(I)/2008" });
    expect(item("SN008")).toMatchObject({
      saleType: "3rd Schedule Goods",
      valueSalesExcludingST: 0,
      fixedNotifiedValueOrRetailPrice: 1180,
      salesTaxApplicable: 180,
    });
    expect(item("SN028").sroItemSerialNo).toBe("70");
  });

  it("a shop without its NTN or province can't run them", () => {
    const { problems } = buildFbrInvoice(fbrTestBill("SN001", { ...SHOP, taxId: null, province: null }), { env: "sandbox" });
    expect(problems.map((p) => p.code)).toEqual(["sellerTaxId", "sellerProvince"]);
  });
});
