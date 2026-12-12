import * as React from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Copy, MessageCircle } from "lucide-react";
import { Button, Modal } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { useReminder, type ReminderFor } from "./PaymentReminder";

/**
 * Reminders to many customers, one after another (plans/research/khata.md): WhatsApp can only open one
 * chat at a time, so each customer's message is shown in turn; sending (WhatsApp or Copy) moves on to the
 * next. Customers who asked not to get reminders are left out, and the end says so.
 */
export function ReminderQueue({ reminders, onClose }: { reminders: ReminderFor[] | null; onClose: () => void }) {
  const { t } = useTranslation("parties");
  const queue = React.useMemo(() => (reminders ?? []).filter((r) => !r.remindersOff), [reminders]);
  const optedOut = (reminders?.length ?? 0) - queue.length;
  const [index, setIndex] = React.useState(0);
  const [sent, setSent] = React.useState(0);
  React.useEffect(() => {
    setIndex(0);
    setSent(0);
  }, [reminders]);
  const current = queue[index];
  const next = (wasSent: boolean) => {
    if (wasSent) setSent((n) => n + 1);
    setIndex((i) => i + 1);
  };

  return (
    <Modal
      open={reminders != null}
      onOpenChange={(open) => !open && onClose()}
      title={t("reminderQueue.title")}
      description={current ? t("reminderQueue.step", { index: index + 1, total: queue.length }) : undefined}
      footer={current ? undefined : <Button onClick={onClose}>{t("reminderQueue.done")}</Button>}
    >
      {current ? (
        <QueueStep key={current.partyId} reminder={current} onNext={next} />
      ) : (
        <div className="flex flex-col items-center gap-2 py-4 text-center">
          <CheckCircle2 className="h-10 w-10 text-success-600" aria-hidden="true" />
          <p className="text-body font-semibold text-neutral-900">{t("reminderQueue.doneTitle")}</p>
          <p className="text-body text-neutral-600">{t("reminderQueue.summary", { sent, skipped: queue.length - sent })}</p>
          {optedOut > 0 && <p className="text-caption text-neutral-500">{t("reminderQueue.optedOut", { count: optedOut })}</p>}
        </div>
      )}
    </Modal>
  );
}

function QueueStep({ reminder, onNext }: { reminder: ReminderFor; onNext: (sent: boolean) => void }) {
  const { t } = useTranslation("parties");
  const { message, whatsAppBlocked, sendWhatsApp, copy } = useReminder(reminder);
  const [busy, setBusy] = React.useState(false);
  const send = async (how: () => Promise<boolean>) => {
    setBusy(true);
    const ok = await how();
    setBusy(false);
    if (ok) onNext(true);
  };
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-body font-semibold text-neutral-900">{reminder.name}</p>
        <p className="text-caption text-neutral-600 tabular-nums">
          {t("reminderQueue.owes", { amount: formatMoney(reminder.balance) })}
          {reminder.overdue > 0 && (
            <span className="text-danger-600"> · {t("reminderQueue.overdue", { amount: formatMoney(reminder.overdue) })}</span>
          )}
        </p>
      </div>
      <p className="whitespace-pre-line rounded-lg bg-neutral-50 p-3 text-caption text-neutral-700">{message}</p>
      {whatsAppBlocked && <p className="text-caption text-warning-800">{whatsAppBlocked}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={() => onNext(false)} disabled={busy} className="me-auto">
          {t("reminderQueue.skip")}
        </Button>
        <Button variant="outline" onClick={() => send(copy)} disabled={busy}>
          <Copy className="h-4 w-4" aria-hidden="true" />
          {t("reminder.copy")}
        </Button>
        <Button variant="success" onClick={() => send(sendWhatsApp)} disabled={busy || !!whatsAppBlocked} autoFocus>
          <MessageCircle className="h-4 w-4" aria-hidden="true" />
          {t("reminderQueue.whatsapp")}
        </Button>
      </div>
    </div>
  );
}
