import * as React from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { businessContactLines, useBusinessImage, usePrintBusiness } from "../lib/use-print-business";

/**
 * The top of every printed A4 document: the shop (logo, name, contact lines) and, opposite, what
 * this document is. Bills pass their own design (bill language, logo switch, the line under the name).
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
    <div className="flex items-start justify-between gap-6 border-b border-neutral-200 pb-6">
      <div className="flex items-start gap-4">
        {showLogo && business.logo && <img src={business.logo} alt="" className="h-16 w-16 object-contain" />}
        <div>
          <p dir="auto" className="text-display text-neutral-900">
            {business.name}
          </p>
          {tagline && (
            <p dir="auto" className="text-body text-neutral-700">
              {tagline}
            </p>
          )}
          {businessContactLines(business, t).map((line) => (
            <p key={line} dir="auto" className="text-caption text-neutral-600">
              {line}
            </p>
          ))}
        </div>
      </div>
      <div className="text-end">{children}</div>
    </div>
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
