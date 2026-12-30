import * as React from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@business-suite/ui";
import { formatMoney, type PrinterType } from "@business-suite/types";
import { businessContactLines, usePrintBusiness } from "../lib/use-print-business";
import { useDeviceSettings } from "../lib/device-settings";
import { useBillDesign, type Bill } from "../lib/bill";
import {
  LineBatches,
  BillAdvanceTaxRow,
  BillChargesRow,
  BillDueLine,
  BillBarcode,
  BillFbr,
  BillFooter,
  BillSaved,
  LineDiscount,
  BillIncludedTax,
  BillKhata,
  BillPayments,
  BillRow,
  BillStamp,
  BillTaxRows,
  Money,
  billDateLine,
  billShowsSubtotal,
} from "./BillParts";
import { roundQty } from "@business-suite/core/client";

/** A rule across the paper: solid black, since grey prints faint and dithered on thermal heads. */
function Rule() {
  return <div className="border-t border-dashed border-black" />;
}

/**
 * Till paper: the @page size is what matters for thermal printing (an 80 mm roll fed A4-sized
 * content prints one line per page forever), so it's a real <style> tag. Everything prints in
 * pure black. The shop's header follows the bill design (logo switch, line under the name). A customer
 * bill also prints in the bill language; staff paper (shift report, test print) stays in the screens' language.
 */
export const ReceiptPaper = React.forwardRef<
  HTMLDivElement,
  {
    printerType: PrinterType;
    /** Roll width in mm; defaults to this computer's printer (Settings → Bills previews other widths). */
    widthMm?: number;
    /** On screen only (Settings preview): no page rules, which would change how this screen prints. */
    preview?: boolean;
    /** A customer bill: printed in the bill language, not the screens'. */
    bill?: boolean;
    /** The branch the paper belongs to (default this till's): its name and address print in the header. */
    branchId?: string | null;
    meta: React.ReactNode;
    children: React.ReactNode;
  }
>(function ReceiptPaper({ printerType, widthMm, preview, bill, branchId, meta, children }, ref) {
  const business = usePrintBusiness(branchId);
  const design = useBillDesign();
  const { t: screenT } = useTranslation("bill");
  const { receiptWidth } = useDeviceSettings();
  const width = widthMm ?? receiptWidth;
  const thermal = printerType === "thermal";
  return (
    <div
      ref={ref}
      dir={bill ? design.dir : undefined}
      lang={bill ? design.language : undefined}
      // A 58 mm roll prints about 48 mm across: smaller sides, so "2 × Rs 160.00" and its amount share a line,
      // and smaller large type, so a total in lakhs stays on the paper.
      className={cn(
        "receipt-view mx-auto flex flex-col gap-2 bg-white p-4 text-body text-black",
        thermal && width < 80 && "px-2 [&_.text-headline]:text-[20px]",
      )}
      style={thermal ? { width: `${width - 6}mm` } : { width: "100%", maxWidth: 480 }}
    >
      {!preview && (
        <style>{thermal ? `@page { size: ${width}mm auto; margin: 3mm; }` : "@page { size: A4; margin: 16mm; }"}</style>
      )}

      <div className="flex flex-col items-center text-center">
        {design.showLogo && business.logo && (
          <img src={business.logo} alt="" className="mb-1 h-12 w-12 object-contain grayscale" />
        )}
        <p dir="auto" className="text-headline font-bold">
          {business.name}
        </p>
        {design.header && (
          <p dir="auto" className="text-caption font-medium">
            {design.header}
          </p>
        )}
        {businessContactLines(business, bill ? design.t : screenT).map((line) => (
          <p key={line} dir="auto" className="text-caption">
            {line}
          </p>
        ))}
        {meta}
      </div>

      <Rule />
      {children}
    </div>
  );
});

/**
 * The POS bill on a thermal roll (58 or 80 mm) or A4: each item on its own line with
 * "qty × rate" and the amount beneath, so long names wrap without squeezing the numbers.
 */
export const ReceiptView = React.forwardRef<
  HTMLDivElement,
  { bill: Bill; printerType: PrinterType; widthMm?: number; preview?: boolean }
>(function ReceiptView({ bill, printerType, widthMm, preview }, ref) {
  const { t } = useBillDesign();
  const itemCount = roundQty(bill.lines.reduce((s, l) => s + l.qty, 0));
  const showSubtotal = billShowsSubtotal(bill);
  const anyExempt = bill.lines.some((l) => l.tax?.kind === "exempt");
  return (
    <ReceiptPaper
      ref={ref}
      bill
      branchId={bill.branchId}
      printerType={printerType}
      widthMm={widthMm}
      preview={preview}
      meta={<BillStamp bill={bill} t={t} />}
    >
      <div className="flex flex-col gap-0.5 text-caption">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span className="font-semibold">{t("billNumber", { number: bill.number })}</span>
          <span dir="ltr" className="tabular-nums">
            {billDateLine(bill)}
          </span>
        </div>
        {bill.party && <p dir="auto">{t("customer", { name: bill.party.name })}</p>}
        {bill.cashierName && <p dir="auto">{t("cashier", { name: bill.cashierName })}</p>}
        <BillDueLine bill={bill} t={t} className="font-semibold" />
      </div>

      <Rule />
      <ul className="flex flex-col gap-1.5">
        {bill.lines.map((line, i) => (
          <li key={`${i}:${line.name}`} className="[break-inside:avoid]">
            <p dir="auto" className="break-words font-medium">
              {line.name}
              {line.tax?.kind === "exempt" && <span className="font-normal"> {t("exemptMark")}</span>}
            </p>
            {line.description && (
              <p dir="auto" className="break-words text-caption">
                {line.description}
              </p>
            )}
            <LineBatches line={line} t={t} />
            {/* Too long for one line (a pack at a big price): the amount drops below, the numbers never break. */}
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-caption">
              <span dir="ltr" className="whitespace-nowrap tabular-nums">
                {line.qty}
                {line.unit && ` ${line.unit}`} × {formatMoney(line.unitPrice)}
              </span>
              <Money paisa={line.amount} className="ms-auto text-body font-semibold" />
            </div>
            <LineDiscount line={line} t={t} />
          </li>
        ))}
      </ul>

      <Rule />
      <div className="flex flex-col gap-0.5">
        {showSubtotal && (
          <BillRow label={`${t("subtotal")} · ${t("itemCount", { count: itemCount })}`} className="text-caption">
            <Money paisa={bill.subtotal} />
          </BillRow>
        )}
        {bill.discount > 0 && (
          <BillRow label={t("discount")} className="text-caption">
            <Money paisa={bill.discount} negative />
          </BillRow>
        )}
        <BillTaxRows bill={bill} t={t} className="text-caption" />
        <BillChargesRow bill={bill} t={t} className="text-caption" />
        <BillAdvanceTaxRow bill={bill} t={t} className="text-caption" />
        <BillRow label={showSubtotal ? t("total") : `${t("total")} · ${t("itemCount", { count: itemCount })}`} strong>
          <Money paisa={bill.total} className="text-headline" />
        </BillRow>
        <BillIncludedTax bill={bill} t={t} className="text-caption" />
        {anyExempt && <p className="text-caption">{t("exemptLegend")}</p>}
        <BillSaved bill={bill} t={t} className="pt-1 text-caption" />
      </div>

      {/* Each block hides itself when it has nothing to say (walk-in, no payments). */}
      <div className="flex flex-col gap-0.5 text-caption empty:hidden">
        <BillPayments bill={bill} t={t} />
      </div>
      <div className="border-t border-dashed border-black pt-2 text-caption empty:hidden">
        <BillKhata bill={bill} t={t} />
      </div>
      <BillFbr bill={bill} t={t} stacked className="border-t border-dashed border-black pt-2 text-center text-caption" />
      <BillFooter bill={bill} t={t} className="pt-1 text-caption" />
      <BillBarcode bill={bill} className="mx-auto h-10 w-auto max-w-[85%]" />
    </ReceiptPaper>
  );
});
