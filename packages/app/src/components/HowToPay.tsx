import { useTranslation } from "react-i18next";
import { useMutation } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { Button } from "@business-suite/ui";
import { whatsAppUrl } from "@business-suite/core/client";
import { formatMoney } from "@business-suite/types";
import type { ShopStanding } from "@business-suite/api";
import { useErrorToast } from "../lib/use-error-toast";

/** What the shop pays us, how, and a WhatsApp message to send the payment's proof or ask. */
export function HowToPay({ standing }: { standing: ShopStanding }) {
  const { t } = useTranslation("plan");
  const { monthlyPrice, howToPay, whatsApp, shopName } = standing;
  return (
    <div className="flex flex-col gap-4">
      {(monthlyPrice > 0 || howToPay) && (
        <div className="flex flex-col gap-3 rounded-lg border border-neutral-200 bg-white p-4">
          {monthlyPrice > 0 && (
            <p className="text-headline text-neutral-900">{t("perMonth", { amount: formatMoney(monthlyPrice) })}</p>
          )}
          {howToPay && (
            <div className="flex flex-col gap-1">
              <p className="text-caption text-neutral-500">{t("howToPay")}</p>
              <p className="select-text whitespace-pre-line break-words text-body text-neutral-900">{howToPay}</p>
            </div>
          )}
        </div>
      )}
      {whatsApp ? (
        <>
          <p className="text-body text-neutral-600">{t("sendProof")}</p>
          <ContactUs whatsApp={whatsApp} text={t("payMessage", { shop: shopName })} />
        </>
      ) : (
        <p className="text-body text-neutral-600">{t("contactUs")}</p>
      )}
    </div>
  );
}

/** Opens a WhatsApp chat with us, the message ready. */
export function ContactUs({ whatsApp, text }: { whatsApp: string; text: string }) {
  const { t } = useTranslation("plan");
  const showError = useErrorToast();
  const open = useMutation({
    mutationFn: () => window.api.openExternal(whatsAppUrl(text, whatsApp)),
    onError: (e) => showError(e),
  });
  return (
    <Button type="button" variant="secondary" className="self-start" isLoading={open.isPending} onClick={() => open.mutate()}>
      <MessageCircle className="h-4 w-4" aria-hidden="true" />
      {t("whatsApp")}
    </Button>
  );
}
