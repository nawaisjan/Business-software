import { fbrDay } from "./payload";
import { fbrLookupSchema, type FbrLookupInput, type FbrOption } from "../validation/fbr.schema";

/**
 * FBR's reference lists (DI API v1.12 §5): where each one is, and its answer in one shape. Never
 * kept in our code: the server reads them from FBR (with the shop's key) and keeps a copy a day.
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const today = () => fbrDay(Date.now());
/** 2024-02-04 → 04-Feb-2024, the form two of FBR's lists want. */
const fbrDate = (day: string) => {
  const [y, m, d] = day.split("-");
  return `${d}-${MONTHS[Number(m) - 1]}-${y}`;
};

/** The list's path and query on FBR's gateway (also the key of the server's copy). */
export function fbrLookupPath(rawInput: FbrLookupInput): string {
  const input = fbrLookupSchema.parse(rawInput);
  const query = (params: Record<string, string | number>) =>
    new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  switch (input.list) {
    case "provinces":
      return "/pdi/v1/provinces";
    case "hsCodes":
      return "/pdi/v1/itemdesccode";
    case "units":
      return "/pdi/v1/uom";
    case "saleTypes":
      return "/pdi/v1/transtypecode";
    case "docTypes":
      return "/pdi/v1/doctypecode";
    case "rates":
      return `/pdi/v2/SaleTypeToRate?${query({ date: fbrDate(input.date ?? today()), transTypeId: input.saleTypeId, originationSupplier: input.provinceCode })}`;
    case "sroSchedules":
      return `/pdi/v1/SroSchedule?${query({ rate_id: input.rateId, date: fbrDate(input.date ?? today()), origination_supplier_csv: input.provinceCode })}`;
    case "sroItems":
      return `/pdi/v2/SROItem?${query({ date: input.date ?? today(), sro_id: input.sroId })}`;
    case "hsUnits":
      return `/pdi/v2/HS_UOM?${query({ hs_code: input.hsCode, annexure_id: input.annexureId })}`;
  }
}

/** Each list's id and text fields, as FBR names them. */
const FIELDS: Record<FbrLookupInput["list"], [id: string, label: string, value?: string]> = {
  provinces: ["stateProvinceCode", "stateProvinceDesc"],
  hsCodes: ["hS_CODE", "description"],
  units: ["uoM_ID", "description"],
  saleTypes: ["transactioN_TYPE_ID", "transactioN_DESC"],
  docTypes: ["docTypeId", "docDescription"],
  rates: ["ratE_ID", "ratE_DESC", "ratE_VALUE"],
  sroSchedules: ["srO_ID", "srO_DESC"],
  sroItems: ["srO_ITEM_ID", "srO_ITEM_DESC"],
  hsUnits: ["uoM_ID", "description"],
};

/**
 * FBR's answer as options. FBR's field names vary in case between lists and versions, so they are
 * matched without case; entries without an id or text are dropped; texts are kept as FBR wrote them
 * (sale types must be sent back exactly), only trimmed.
 */
export function readFbrList(list: FbrLookupInput["list"], body: unknown): FbrOption[] {
  if (!Array.isArray(body)) throw new Error("FBR sent a list we couldn't read.");
  const [idField, labelField, valueField] = FIELDS[list].map((f) => f?.toLowerCase());
  return body.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== "object") return [];
    const fields = new Map(Object.entries(entry).map(([k, v]) => [k.toLowerCase(), v]));
    const id = fields.get(idField!);
    const label = fields.get(labelField!);
    if ((typeof id !== "string" && typeof id !== "number") || typeof label !== "string" || !label.trim()) return [];
    const value = valueField ? fields.get(valueField) : undefined;
    return [{ id: String(id).trim(), label: label.trim(), ...(typeof value === "number" ? { value } : {}) }];
  });
}
