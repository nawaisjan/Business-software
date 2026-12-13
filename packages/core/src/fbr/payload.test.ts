import { describe, it, expect } from "vitest";
import { buildFbrInvoice, fbrTaxId, readFbrResponse, type FbrBill, type FbrBillLine } from "./payload";

const line = (over: Partial<FbrBillLine> = {}): FbrBillLine => ({
  name: "Soap",
  hsCode: "3401.1100",
  uom: null,
  qty: 400,
  taxable: 100_000,
  tax: 18_000,
  furtherTax: 0,
  discount: 0,
  taxRate: 1800,
  taxKind: "charged",
  ...over,
});
const bill = (over: Partial<FbrBill> = {}): FbrBill => ({
  date: new Date(2025, 4, 10, 15).getTime(),
  seller: { name: "Company 8", taxId: "8885801-2", province: "sindh", address: "Karachi" },
  buyer: { name: "Fertilizer Co", taxId: "2046004", strn: "3277876123456", province: "sindh", address: "Karachi" },
  lines: [line()],
  ...over,
});

describe("FBR invoice JSON", () => {
  it("a standard-rate sale to a registered buyer matches FBR's SN001 sample", () => {
    const { invoice, problems } = buildFbrInvoice(bill(), { env: "sandbox", scenarioId: "SN001" });
    expect(problems).toEqual([]);
    expect(invoice).toEqual({
      invoiceType: "Sale Invoice",
      invoiceDate: "2025-05-10",
      sellerNTNCNIC: "8885801",
      sellerBusinessName: "Company 8",
      sellerProvince: "SINDH",
      sellerAddress: "Karachi",
      buyerNTNCNIC: "2046004",
      buyerBusinessName: "Fertilizer Co",
      buyerProvince: "SINDH",
      buyerAddress: "Karachi",
      buyerRegistrationType: "Registered",
      invoiceRefNo: "",
      scenarioId: "SN001",
      items: [
        {
          hsCode: "3401.1100",
          productDescription: "Soap",
          rate: "18%",
          uoM: "Numbers, pieces, units",
          quantity: 400,
          totalValues: 1180,
          valueSalesExcludingST: 1000,
          fixedNotifiedValueOrRetailPrice: 0,
          salesTaxApplicable: 180,
          salesTaxWithheldAtSource: 0,
          extraTax: "",
          furtherTax: 0,
          sroScheduleNo: "",
          fedPayable: 0,
          discount: 0,
          saleType: "Goods at standard rate (default)",
          sroItemSerialNo: "",
        },
      ],
    });
  });

  it("live bills never carry a scenario; a walk-in is unregistered in the shop's province", () => {
    const { invoice } = buildFbrInvoice(bill({ buyer: null }), { env: "live", scenarioId: "SN002" });
    expect(invoice).not.toHaveProperty("scenarioId");
    expect(invoice).toMatchObject({
      buyerNTNCNIC: "",
      buyerBusinessName: "Walk-in customer",
      buyerProvince: "SINDH",
      buyerRegistrationType: "Unregistered",
    });
  });

  it("an unregistered buyer's further tax goes in its own field and in the line total", () => {
    const { invoice } = buildFbrInvoice(
      bill({ buyer: { name: "Ali", taxId: null, province: "punjab", address: null }, lines: [line({ furtherTax: 4000 })] }),
      { env: "live" },
    );
    expect(invoice.buyerRegistrationType).toBe("Unregistered");
    expect(invoice.items[0]).toMatchObject({ furtherTax: 40, totalValues: 1220, salesTaxApplicable: 180 });
  });

  it("3rd Schedule goods report the printed price and the tax inside it", () => {
    const { invoice } = buildFbrInvoice(bill({ lines: [line({ taxKind: "paid_before", taxable: 11_800, tax: 0 })] }), {
      env: "live",
    });
    expect(invoice.items[0]).toMatchObject({
      saleType: "3rd Schedule Goods",
      rate: "18%",
      valueSalesExcludingST: 0,
      fixedNotifiedValueOrRetailPrice: 118,
      salesTaxApplicable: 18,
    });
  });

  it("lists what's missing: NTN, province, HS codes, and FBR's schedule for exempt or reduced goods", () => {
    const { problems } = buildFbrInvoice(
      bill({
        seller: { name: "Shop", taxId: "12", province: null, address: null },
        buyer: { name: "Dealer", taxId: null, strn: "abc", province: null, address: null },
        lines: [
          line({ hsCode: "3401" }),
          line({ name: "Flour", taxKind: "exempt", taxRate: 0, tax: 0 }),
          line({ name: "Rice", taxRate: 1000 }),
        ],
      }),
      { env: "live" },
    );
    expect(problems).toEqual([
      { code: "sellerTaxId" },
      { code: "sellerProvince" },
      { code: "buyerTaxId" },
      { code: "hsCode", line: 0, item: "Soap" },
      { code: "saleTypeDetails", line: 1, item: "Flour" },
      { code: "saleTypeDetails", line: 2, item: "Rice" },
    ]);
  });

  it("a tax type's own FBR details are used as given", () => {
    const { invoice, problems } = buildFbrInvoice(
      bill({
        lines: [
          line({
            taxRate: 1000,
            saleType: "Goods at Reduced Rate",
            sroScheduleNo: "EIGHTH SCHEDULE Table 1",
            sroItemSerialNo: "82",
          }),
        ],
      }),
      { env: "live" },
    );
    expect(problems).toEqual([]);
    expect(invoice.items[0]).toMatchObject({
      rate: "10%",
      saleType: "Goods at Reduced Rate",
      sroScheduleNo: "EIGHTH SCHEDULE Table 1",
      sroItemSerialNo: "82",
    });
  });

  it("a sale type FBR ties to an SRO needs its details even when the tax type names it; others don't", () => {
    const named = buildFbrInvoice(bill({ lines: [line({ taxRate: 1800, saleType: "Goods at Reduced Rate" })] }), { env: "live" });
    expect(named.problems).toEqual([{ code: "saleTypeDetails", line: 0, item: "Soap" }]);
    const other = buildFbrInvoice(bill({ lines: [line({ saleType: "Goods at standard rate (default)" })] }), { env: "live" });
    expect(other.problems).toEqual([]);
  });

  it("a registered buyer needs an NTN or CNIC: the STRN is never sent in its place", () => {
    const { invoice, problems } = buildFbrInvoice(
      bill({ buyer: { name: "X", taxId: null, strn: "3277876123456", province: "sindh", address: "" } }),
      {
        env: "live",
      },
    );
    expect(problems).toEqual([{ code: "buyerTaxId" }]);
    expect(invoice.buyerNTNCNIC).toBe("");
  });

  it("an exempt line's rate reads Exempt", () => {
    const { invoice } = buildFbrInvoice(bill({ lines: [line({ taxKind: "exempt", taxRate: 0, tax: 0 })] }), { env: "live" });
    expect(invoice.items[0]).toMatchObject({ rate: "Exempt", saleType: "Exempt goods", salesTaxApplicable: 0 });
  });

  it("NTN and CNIC in FBR's form", () => {
    expect(["1234567-8", "1234567", "35202-1234567-1", "12", null].map(fbrTaxId)).toEqual([
      "1234567",
      "1234567",
      "3520212345671",
      "",
      "",
    ]);
  });
});

describe("FBR's answers", () => {
  const valid = JSON.stringify({
    invoiceNumber: "7000007DI1747119701593",
    dated: "2025-05-13 12:01:41",
    validationResponse: {
      statusCode: "00",
      status: "Valid",
      error: "",
      invoiceStatuses: [
        { itemSNo: "1", statusCode: "00", status: "Valid", invoiceNo: "7000007DI1747119701593-1", errorCode: "", error: "" },
      ],
    },
  });

  it("valid: accepted with FBR's number", () => {
    expect(readFbrResponse(200, valid)).toEqual({ kind: "accepted", invoiceNumber: "7000007DI1747119701593" });
  });

  it("invalid bill or invalid line: refused with FBR's reason", () => {
    expect(
      readFbrResponse(
        200,
        '{"validationResponse":{"statusCode":"01","status":"Invalid","errorCode":"0052","error":"Provide proper HS Code","invoiceStatuses":null}}',
      ),
    ).toEqual({ kind: "refused", message: "0052: Provide proper HS Code" });
    expect(
      readFbrResponse(
        200,
        '{"validationResponse":{"statusCode":"00","status":"invalid","error":"","invoiceStatuses":[{"itemSNo":"1","statusCode":"01","errorCode":"0046","error":"Provide rate."}]}}',
      ),
    ).toEqual({ kind: "refused", message: "Line 1: 0046: Provide rate." });
  });

  it("key and address problems, FBR down, and unreadable answers", () => {
    expect(readFbrResponse(401, "").kind).toBe("key");
    expect(
      readFbrResponse(200, '{"validationResponse":{"statusCode":"01","errorCode":"0401","error":"Unauthorized"}}').kind,
    ).toBe("key");
    expect(readFbrResponse(500, "oops").kind).toBe("retry");
    expect(readFbrResponse(200, "<html>").kind).toBe("retry");
  });

  it("reads PRAL's JSON with trailing commas", () => {
    expect(readFbrResponse(200, valid.replace(/}\]/, ",}]").replace(/}}$/, "},}"))).toMatchObject({ kind: "accepted" });
  });
});
