import type { BusinessProfile } from "@business-suite/core";
import type { UpdateBillSettingsInput } from "@business-suite/core/client";

/** The shop's saved bill settings, as updateBillSettings takes them (it saves the whole set). */
export function billSettingsOf(business: BusinessProfile): UpdateBillSettingsInput {
  return {
    billHeader: business.billHeader ?? "",
    billFooter: business.billFooter ?? "",
    billLanguage: business.billLanguage,
    billShowLogo: business.billShowLogo,
    billShowBalance: business.billShowBalance,
    billShowSaved: business.billShowSaved,
    billAmountInWords: business.billAmountInWords,
    billSignatureLines: business.billSignatureLines,
    showSaleProfit: business.showSaleProfit,
    costHintOnSale: business.costHintOnSale,
    costHintOnPos: business.costHintOnPos,
  };
}
