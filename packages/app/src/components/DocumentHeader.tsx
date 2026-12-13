import * as React from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { businessContactLines, useBusinessImage, usePrintBusiness } from "../lib/use-print-business";

/**
 * The letterhead of every printed A4 document: logo, the shop's name on its own full-width line,
 * the contact details on one line, a heavy rule, then what this document is (`children`). Bills
 * pass their own design (bill language, logo switch, the line under the name).
 */
export function DocumentHeader({
  children,
  t: billT,
  showLogo = true,
  tagline,
  branchId,
}: {
  children: React.ReactNode;
  t?: TFunction;
  showLogo?: boolean;
  tagline?: string | null;
  /** The document's branch (default this till's), printed under the name when there are several. */
  branchId?: string | null;
}) {
  const { t: appT } = useTranslation();
  const t = billT ?? appT;
  const business = usePrintBusiness(branchId);
  return (
    <header className="flex flex-col gap-5">
      <div className="flex items-center gap-4 border-b-2 border-neutral-900 pb-4">
        {showLogo && business.logo && (
          <img
            src={business.logo}
            alt=""
            className="h-16 w-16 shrink-0 object-contain mix-blend-multiply [filter:brightness(1.06)]"
          />
        )}
        <div className="min-w-0">
          <p dir="auto" className="text-headline font-bold text-neutral-900">
            {business.name}
          </p>
          {tagline && (
            <p dir="auto" className="text-body font-medium text-neutral-700">
              {tagline}
            </p>
          )}
          {/* Each detail stays whole: "Phone: 0308…" moves down together rather than splitting. */}
          <p dir="auto" className="text-caption text-neutral-600">
            {businessContactLines(business, t).map((line, i) => (
              <React.Fragment key={line}>
                {i > 0 && " · "}
                <span className="whitespace-nowrap">{line}</span>
              </React.Fragment>
            ))}
          </p>
        </div>
      </div>
      <div>{children}</div>
    </header>
  );
}

/** "How to pay": the shop's payment details and QR, when it has set them (Settings). Nothing otherwise. */
export function PaymentDetailsBlock({ heading }: { heading?: string } = {}) {
  const { t } = useTranslation("parties");
  const business = usePrintBusiness();
  const qr = useBusinessImage("paymentQr", business.hasPaymentQr);
  if (!business.paymentDetails && !qr) return null;
  return (
    <div className="flex items-start justify-between gap-6 rounded-lg border border-neutral-200 p-4 [break-inside:avoid]">
      <div>
        <p className="text-caption font-medium uppercase text-neutral-500">{heading ?? t("statement.howToPay")}</p>
        {business.paymentDetails && (
          <p dir="auto" className="whitespace-pre-line text-body text-neutral-800">
            {business.paymentDetails}
          </p>
        )}
      </div>
      {qr && <img src={qr} alt={t("statement.qrAlt")} className="h-28 w-28 shrink-0 object-contain" />}
    </div>
  );
}
