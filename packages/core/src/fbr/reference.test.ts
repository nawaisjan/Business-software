import { describe, it, expect } from "vitest";
import { fbrLookupPath, readFbrList } from "./reference";

describe("FBR reference lists", () => {
  it("asks each list at FBR's address, with dates in the form each one wants", () => {
    expect(fbrLookupPath({ list: "provinces" })).toBe("/pdi/v1/provinces");
    expect(fbrLookupPath({ list: "hsCodes" })).toBe("/pdi/v1/itemdesccode");
    expect(fbrLookupPath({ list: "units" })).toBe("/pdi/v1/uom");
    expect(fbrLookupPath({ list: "saleTypes" })).toBe("/pdi/v1/transtypecode");
    expect(fbrLookupPath({ list: "rates", saleTypeId: 18, provinceCode: 1, date: "2024-02-24" })).toBe(
      "/pdi/v2/SaleTypeToRate?date=24-Feb-2024&transTypeId=18&originationSupplier=1",
    );
    expect(fbrLookupPath({ list: "sroSchedules", rateId: 413, provinceCode: 1, date: "2024-02-04" })).toBe(
      "/pdi/v1/SroSchedule?rate_id=413&date=04-Feb-2024&origination_supplier_csv=1",
    );
    expect(fbrLookupPath({ list: "sroItems", sroId: 389, date: "2025-03-25" })).toBe(
      "/pdi/v2/SROItem?date=2025-03-25&sro_id=389",
    );
    expect(fbrLookupPath({ list: "hsUnits", hsCode: "5904.9000" })).toBe("/pdi/v2/HS_UOM?hs_code=5904.9000&annexure_id=3");
  });

  it("refuses unknown lists and bad details (nothing odd reaches FBR's address)", () => {
    expect(() => fbrLookupPath({ list: "users" } as never)).toThrow();
    expect(() => fbrLookupPath({ list: "hsUnits", hsCode: "5904&x=1" })).toThrow();
    expect(() => fbrLookupPath({ list: "rates", saleTypeId: -1, provinceCode: 1 })).toThrow();
  });

  it("reads FBR's answers as id + text, whatever the field case; drops broken entries; keeps FBR's exact text", () => {
    expect(
      readFbrList("rates", [
        { ratE_ID: 734, ratE_DESC: "18% along with rupees 60 per kilogram", ratE_VALUE: 18 },
        { rate_id: 280, rate_desc: " 0% ", rate_value: 0 },
        { ratE_ID: 1 },
        null,
      ]),
    ).toEqual([
      { id: "734", label: "18% along with rupees 60 per kilogram", value: 18 },
      { id: "280", label: "0%", value: 0 },
    ]);
    expect(readFbrList("hsCodes", [{ hS_CODE: "3401.1100", description: "SOAP" }])).toEqual([{ id: "3401.1100", label: "SOAP" }]);
    expect(() => readFbrList("units", { error: "x" })).toThrow("FBR sent a list we couldn't read.");
  });
});
