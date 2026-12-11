import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import type { BusinessImage } from "@business-suite/core";

/** What an invoice or receipt prints about the shop itself. */
export interface PrintBusiness {
  name: string;
  /** The branch the document belongs to, once the business has more than one (printed under the name). */
  branchName?: string | null;
  phone?: string | null;
  address?: string | null;
  ntn?: string | null;
  /** Sales tax registration number. */
  strn?: string | null;
  /** Data URL, or null. */
  logo?: string | null;
  /** How customers can pay (Raast ID, IBAN…); printed on statements. */
  paymentDetails?: string | null;
  hasPaymentQr?: boolean;
}

/** One of the shop's pictures as a data URL, fetched only when the shop has one. */
export function useBusinessImage(kind: BusinessImage, exists: boolean | undefined): string | null {
  const { data } = useQuery({
    queryKey: ["business-image", kind],
    queryFn: () => window.api.getBusinessImage(kind),
    enabled: !!exists,
  });
  return exists && data ? `data:image/png;base64,${data}` : null;
}

/**
 * The shop's printable details: profile from the onboarding status, logo fetched only if one is set.
 * With more than one branch, the document's branch (`branchId`; default this till's) adds its name,
 * and its own address and phone replace the business's (plans/research/branches.md).
 */
export function usePrintBusiness(branchId?: string | null): PrintBusiness {
  const { data: status } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
  });
  const business = status?.business;
  const logo = useBusinessImage("logo", business?.hasLogo);
  const otherBranch = branchId != null && status != null && branchId !== status.branchId;
  const { data: branches } = useQuery({ queryKey: ["branches"], queryFn: () => window.api.listBranches(), enabled: otherBranch });
  const branch = otherBranch
    ? branches?.find((b) => b.id === branchId)
    : (status?.branchCount ?? 1) > 1
      ? status?.branch
      : undefined;
  return {
    name: business?.name ?? "",
    branchName: branch?.name,
    phone: branch?.phone || business?.phone,
    address: branch?.address || business?.address,
    ntn: business?.ntn,
    strn: business?.strn,
    logo,
    paymentDetails: business?.paymentDetails,
    hasPaymentQr: business?.hasPaymentQr,
  };
}

/** The contact lines under the shop name (address, phone, NTN, STRN), in print order. */
export function businessContactLines(business: PrintBusiness, t: TFunction): string[] {
  return [
    business.branchName,
    business.address,
    business.phone ? t("bill:phone", { phone: business.phone }) : null,
    business.ntn ? t("bill:ntn", { ntn: business.ntn }) : null,
    business.strn ? t("bill:strn", { strn: business.strn }) : null,
  ].filter((line): line is string => !!line);
}
