import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Copy, MessageCircle } from "lucide-react";
import { Button, useToast } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { toWhatsAppNumber } from "@business-suite/core/client";
import { formatDateLabel } from "../lib/date-range";
import { usePrintBusiness } from "../lib/use-print-business";
import { useErrorToast } from "../lib/use-error-toast";
import { whatsAppUrl } from "../lib/whatsapp";

export interface ReminderFor {
  partyId: string;
  name: string;
  phone: string | null;
  /** Paisa they owe. */
  balance: number;
  overdue: number;
  oldestOpenAt: number;
  /** They asked not to get reminders: the buttons stay off and say why. */
  remindersOff?: boolean;
}

/**
 * A polite payment reminder (plans/research/credit-control.md): the message, and the two ways to
 * send it. WhatsApp opens the customer's chat with the message ready to review and send; "Copy" is
 * for SMS or anything else. Nothing is sent automatically (plans/research/khata.md). Either one notes
 * the date, which takes the customer off "Reminders to send" for a week. Resolves true once sent.
 */
export function useReminder(reminder: ReminderFor) {
  const { t } = useTranslation("parties");
  const toast = useToast();
  const queryClient = useQueryClient();
  const showError = useErrorToast();
  const shop = usePrintBusiness();
  const hasWhatsApp = toWhatsAppNumber(reminder.phone) != null;
  const off = !!reminder.remindersOff;

  const message = [
    t("reminder.greeting", { name: reminder.name }),
    t("reminder.balance", {
      shop: shop.name,
      amount: formatMoney(reminder.balance),
    }),
    reminder.overdue > 0
      ? t("reminder.overdue", {
          amount: formatMoney(reminder.overdue),
          date: formatDateLabel(reminder.oldestOpenAt),
        })
      : null,
    shop.paymentDetails ? t("reminder.howToPay", { details: shop.paymentDetails }) : null,
    t("reminder.closing"),
    shop.phone ? `${shop.name} · ${shop.phone}` : shop.name,
  ]
    .filter(Boolean)
    .join("\n");

  /** Best effort: the reminder went out even if noting the date fails, so that never shows an error. */
  async function noteSent() {
    try {
      await window.api.markPartyReminded(reminder.partyId);
      void queryClient.invalidateQueries({ queryKey: ["parties"] });
      void queryClient.invalidateQueries({ queryKey: ["reports", "ageing"] });
    } catch {
      // ignored on purpose
    }
  }

  async function sendWhatsApp() {
    try {
      await window.api.openExternal(whatsAppUrl(message, reminder.phone));
      await noteSent();
      return true;
    } catch (e) {
      showError(e, t("reminder.whatsappFailed"));
      return false;
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      toast.success(t("reminder.copied"));
      await noteSent();
      return true;
    } catch (e) {
      showError(e, t("reminder.copyFailed"));
      return false;
    }
  }

  /** Why WhatsApp can't be used, if it can't. */
  const whatsAppBlocked = off ? t("reminder.optedOut") : hasWhatsApp ? null : t("reminder.noNumber");
  return { message, off, whatsAppBlocked, sendWhatsApp, copy };
}

/** The WhatsApp and Copy buttons for one customer. */
export function PaymentReminder({ reminder, compact = false }: { reminder: ReminderFor; compact?: boolean }) {
  const { t } = useTranslation("parties");
  const { off, whatsAppBlocked, sendWhatsApp, copy } = useReminder(reminder);
  const whatsAppLabel = t("reminder.whatsappFor", { name: reminder.name });
  const copyLabel = t("reminder.copyFor", { name: reminder.name });

  return (
    <div className="flex gap-2">
      <Button
        size={compact ? "icon" : "sm"}
        variant={compact ? "ghost" : "success"}
        onClick={sendWhatsApp}
        disabled={!!whatsAppBlocked}
        title={whatsAppBlocked ?? whatsAppLabel}
        aria-label={whatsAppLabel}
      >
        <MessageCircle className="h-4 w-4" aria-hidden="true" />
        {!compact && t("reminder.whatsapp")}
      </Button>
      <Button
        size={compact ? "icon" : "sm"}
        variant={compact ? "ghost" : "outline"}
        onClick={copy}
        disabled={off}
        title={off ? t("reminder.optedOut") : copyLabel}
        aria-label={copyLabel}
      >
        <Copy className="h-4 w-4" aria-hidden="true" />
        {!compact && t("reminder.copy")}
      </Button>
    </div>
  );
}
