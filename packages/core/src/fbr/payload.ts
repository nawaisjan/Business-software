import type { FbrEnv, Province, TaxKind } from "@business-suite/types";
import { HS_CODE_PATTERN } from "../validation/item.schema";

/**
 * A bill in FBR Digital Invoicing's shape (PRAL DI API v1.12, plans/research/fbr-integration.md).
 * Pure: the sender loads the bill, this turns it into FBR's JSON and lists what's missing first.
 */

/** FBR's province names (its /pdi/v1/provinces list). */
export const FBR_PROVINCE_NAMES: Record<Province, string> = {
  punjab: "PUNJAB",
  sindh: "SINDH",
  kpk: "KHYBER PAKHTUNKHWA",
  balochistan: "BALOCHISTAN",
  islamabad: "CAPITAL TERRITORY",
  gilgit_baltistan: "GILGIT BALTISTAN",
  ajk: "AZAD JAMMU AND KASHMIR",
};

/** FBR's unit when an item's unit has none of its own. */
export const FBR_DEFAULT_UOM = "Numbers, pieces, units";
/** The standard sales tax rate (hundredths of a percent): lower charged rates are FBR's "reduced rate". */
export const FBR_STANDARD_RATE = 1800;

export interface FbrParty {
  name: string;
  /** NTN (1234567 or 1234567-8) or CNIC, as saved. */
  taxId: string | null;
  strn?: string | null;
  province: Province | null;
  address: string | null;
}

export interface FbrBillLine {
  /** Our item (a problem's Fix link opens it); not sent to FBR. */
  itemId?: string;
  name: string;
  hsCode: string | null;
  /** FBR's unit name; null = FBR_DEFAULT_UOM. */
  uom: string | null;
  qty: number;
  /** Paisa: value without tax (after the bill discount), sales tax, further tax, its own discount with its share of the bill's. */
  taxable: number;
  tax: number;
  furtherTax: number;
  discount: number;
  taxRate: number | null;
  taxKind: TaxKind | null;
  /** From the item's tax type, when FBR needs more than the kind tells (reduced, exempt, zero-rated goods). */
  saleType?: string | null;
  sroScheduleNo?: string | null;
  sroItemSerialNo?: string | null;
}

export interface FbrBill {
  /** The bill's day (Unix ms; the server's time zone is the shops'). */
  date: number;
  seller: FbrParty;
  /** Null = a walk-in customer. */
  buyer: FbrParty | null;
  lines: FbrBillLine[];
}

/** Something to fix before FBR will take the bill; `line` is the bill line's index. */
export type FbrProblem =
  | { code: "sellerTaxId" | "sellerProvince" | "notTaxBill" | "buyerTaxId" }
  | { code: "hsCode" | "saleTypeDetails"; line: number; item: string };

export interface FbrInvoiceItem {
  hsCode: string;
  productDescription: string;
  rate: string;
  uoM: string;
  quantity: number;
  totalValues: number;
  valueSalesExcludingST: number;
  fixedNotifiedValueOrRetailPrice: number;
  salesTaxApplicable: number;
  salesTaxWithheldAtSource: number;
  extraTax: string;
  furtherTax: number;
  sroScheduleNo: string;
  fedPayable: number;
  discount: number;
  saleType: string;
  sroItemSerialNo: string;
}

export interface FbrInvoice {
  invoiceType: "Sale Invoice";
  invoiceDate: string;
  sellerNTNCNIC: string;
  sellerBusinessName: string;
  sellerProvince: string;
  sellerAddress: string;
  buyerNTNCNIC: string;
  buyerBusinessName: string;
  buyerProvince: string;
  buyerAddress: string;
  buyerRegistrationType: "Registered" | "Unregistered";
  invoiceRefNo: string;
  /** Sandbox only: which test scenario this is. */
  scenarioId?: string;
  items: FbrInvoiceItem[];
}

/** NTN as FBR takes it (7 digits, no check digit) or a CNIC (13 digits); "" when not a valid one. */
export function fbrTaxId(value: string | null | undefined): string {
  const digits = (value ?? "").replace(/\D/g, "");
  if (digits.length === 13) return digits;
  if (digits.length === 7 || digits.length === 8) return digits.slice(0, 7);
  return "";
}

const rupees = (paisa: number) => Math.round(paisa) / 100;
/** yyyy-mm-dd in local time (the server runs in the shops' time zone). */
export const fbrDay = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** FBR's sale types that need the SRO / schedule and its item serial number. */
const NEEDS_SRO = new Set(["goods at reduced rate", "exempt goods", "goods at zero-rate"]);

/** FBR's sale type for a line (or a tax type): its own, else from its kind and rate; and whether it needs SRO details. */
export function fbrSaleTypeOf(line: Pick<FbrBillLine, "saleType" | "taxKind" | "taxRate">): {
  saleType: string;
  needsSro: boolean;
} {
  const rate = line.taxRate ?? 0;
  const saleType =
    line.saleType?.trim() ||
    (line.taxKind === "exempt"
      ? "Exempt goods"
      : line.taxKind === "paid_before"
        ? "3rd Schedule Goods"
        : rate === 0
          ? "Goods at zero-rate"
          : rate < FBR_STANDARD_RATE
            ? "Goods at Reduced Rate"
            : "Goods at standard rate (default)");
  return { saleType, needsSro: NEEDS_SRO.has(saleType.toLowerCase()) };
}

function itemOf(line: FbrBillLine): FbrInvoiceItem {
  const rate = line.taxRate ?? 0;
  const { saleType } = fbrSaleTypeOf(line);
  // 3rd Schedule goods: taxed by the maker on the printed retail price; the bill reports that price and the tax inside it.
  const thirdSchedule = line.taxKind === "paid_before";
  const retail = line.taxable + line.tax;
  const taxInside = thirdSchedule ? Math.round((retail * rate) / (10_000 + rate)) : line.tax;
  return {
    hsCode: line.hsCode?.trim() ?? "",
    productDescription: line.name,
    rate: line.taxKind === "exempt" ? "Exempt" : `${rate / 100}%`,
    uoM: line.uom?.trim() || FBR_DEFAULT_UOM,
    quantity: line.qty,
    totalValues: rupees(line.taxable + line.tax + line.furtherTax),
    valueSalesExcludingST: thirdSchedule ? 0 : rupees(line.taxable),
    fixedNotifiedValueOrRetailPrice: thirdSchedule ? rupees(retail) : 0,
    salesTaxApplicable: rupees(taxInside),
    salesTaxWithheldAtSource: 0,
    extraTax: "",
    furtherTax: rupees(line.furtherTax),
    sroScheduleNo: line.sroScheduleNo?.trim() ?? "",
    fedPayable: 0,
    discount: rupees(line.discount),
    saleType,
    sroItemSerialNo: line.sroItemSerialNo?.trim() ?? "",
  };
}

/** The bill as FBR's JSON, and everything that must be fixed first (empty = ready to send). */
export function buildFbrInvoice(
  bill: FbrBill,
  options: { env: FbrEnv; scenarioId?: string },
): { invoice: FbrInvoice; problems: FbrProblem[] } {
  const problems: FbrProblem[] = [];
  const sellerTaxId = fbrTaxId(bill.seller.taxId);
  if (!sellerTaxId) problems.push({ code: "sellerTaxId" });
  if (!bill.seller.province) problems.push({ code: "sellerProvince" });
  if (!bill.lines.some((l) => l.taxKind != null)) problems.push({ code: "notTaxBill" });

  const buyer = bill.buyer;
  const registered = !!buyer?.strn?.trim();
  // FBR wants the buyer's NTN or CNIC here, never the STRN.
  const buyerTaxId = fbrTaxId(buyer?.taxId);
  if (registered && !buyerTaxId) problems.push({ code: "buyerTaxId" });

  bill.lines.forEach((line, i) => {
    if (!HS_CODE_PATTERN.test(line.hsCode?.trim() ?? "")) problems.push({ code: "hsCode", line: i, item: line.name });
    if (fbrSaleTypeOf(line).needsSro && !(line.sroScheduleNo?.trim() && line.sroItemSerialNo?.trim()))
      problems.push({ code: "saleTypeDetails", line: i, item: line.name });
  });

  const sellerProvince = bill.seller.province ? FBR_PROVINCE_NAMES[bill.seller.province] : "";
  const invoice: FbrInvoice = {
    invoiceType: "Sale Invoice",
    invoiceDate: fbrDay(bill.date),
    sellerNTNCNIC: sellerTaxId,
    sellerBusinessName: bill.seller.name,
    sellerProvince,
    sellerAddress: bill.seller.address ?? "",
    buyerNTNCNIC: buyerTaxId,
    buyerBusinessName: buyer?.name ?? "Walk-in customer",
    // A walk-in buys where the shop is.
    buyerProvince: buyer?.province ? FBR_PROVINCE_NAMES[buyer.province] : sellerProvince,
    buyerAddress: buyer?.address ?? "",
    buyerRegistrationType: registered ? "Registered" : "Unregistered",
    invoiceRefNo: "",
    ...(options.env === "sandbox" && options.scenarioId ? { scenarioId: options.scenarioId } : {}),
    items: bill.lines.map(itemOf),
  };
  return { invoice, problems };
}

/** What FBR's answer means for the bill. */
export type FbrOutcome =
  | { kind: "accepted"; invoiceNumber: string | null }
  | { kind: "refused"; message: string }
  /** Didn't reach FBR, or FBR's side failed: safe to try again later. */
  | { kind: "retry"; message: string }
  /** The key is wrong or this server's address isn't allowed: nothing is sent until the owner fixes it. */
  | { kind: "key"; message: string };

/** PRAL sometimes sends JSON with trailing commas. */
function parseLoose(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    try {
      return JSON.parse(text.replace(/,\s*([}\]])/g, "$1"));
    } catch {
      return null;
    }
  }
}

interface FbrResponseBody {
  invoiceNumber?: string | null;
  validationResponse?: {
    statusCode?: string;
    errorCode?: string;
    error?: string;
    invoiceStatuses?: { itemSNo?: string; statusCode?: string; errorCode?: string; error?: string }[] | null;
  };
}

const KEY_ERRORS = new Set(["0401", "0402"]);

/** Reads FBR's HTTP answer (status and body text). */
export function readFbrResponse(httpStatus: number, body: string): FbrOutcome {
  if (httpStatus === 401 || httpStatus === 403)
    return { kind: "key", message: "FBR did not accept the key. Check the key and that this server's address is allowed." };
  if (httpStatus >= 500 || httpStatus === 429) return { kind: "retry", message: `FBR is not working right now (${httpStatus}).` };
  const parsed = parseLoose(body) as FbrResponseBody | null;
  const v = parsed?.validationResponse;
  if (httpStatus !== 200 || !v) return { kind: "retry", message: `FBR sent an answer we couldn't read (${httpStatus}).` };
  const errorCode = v.errorCode?.trim() ?? "";
  if (KEY_ERRORS.has(errorCode)) return { kind: "key", message: v.error?.trim() || "FBR did not accept the key." };
  const badLines = (v.invoiceStatuses ?? []).filter((s) => s.statusCode !== "00");
  if (v.statusCode !== "00" || badLines.length) {
    const messages = [
      ...(v.statusCode !== "00" ? [[errorCode, v.error?.trim()].filter(Boolean).join(": ")] : []),
      ...badLines.map((s) => `Line ${s.itemSNo ?? "?"}: ${[s.errorCode, s.error?.trim()].filter(Boolean).join(": ")}`),
    ].filter(Boolean);
    return { kind: "refused", message: messages.join("\n") || "FBR refused the bill." };
  }
  return { kind: "accepted", invoiceNumber: parsed?.invoiceNumber?.trim() || null };
}
