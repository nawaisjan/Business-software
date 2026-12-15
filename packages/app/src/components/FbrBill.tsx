import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Ban, Check, CircleAlert, CircleHelp, Clock } from "lucide-react";
import { Button, ConfirmDialog, Input, cn, useToast } from "@business-suite/ui";
import type { FbrBillProblem, SaleDetail } from "@business-suite/core";
import type { FbrStatus } from "@business-suite/types";
import { formatDateTimeLabel } from "../lib/date-range";
import { invalidateBusinessData } from "../lib/invalidate";
import { ipcErrorMessage } from "../lib/errors";
import { useCan } from "../lib/use-can";
import { useErrorToast } from "../lib/use-error-toast";
import { FbrCancelDialog } from "./FbrCancelDialog";

/** The looks of a bill at FBR ("sending" looks like waiting). */
const LOOK = {
  sent: { key: "sent", icon: Check, className: "bg-success-50 text-success-700" },
  waiting: { key: "waiting", icon: Clock, className: "bg-neutral-100 text-neutral-600" },
  failed: { key: "failed", icon: CircleAlert, className: "bg-danger-50 text-danger-700" },
  unknown: { key: "unknown", icon: CircleHelp, className: "bg-warning-50 text-warning-800" },
  cancelled: { key: "cancelled", icon: Ban, className: "bg-neutral-100 text-neutral-600" },
  /** Deleted here, still at FBR. */
  toCancel: { key: "toCancel", icon: CircleAlert, className: "bg-danger-50 text-danger-700" },
} as const;
function lookOf(status: FbrStatus, deleted: boolean) {
  if (status === "pending" || status === "sending") return LOOK.waiting;
  return LOOK[deleted && status === "sent" ? "toCancel" : status];
}

/** Whether a deleted bill still has something to say about FBR: not if FBR never had it. */
export const deletedBillAtFbr = (status: FbrStatus | null | undefined): status is FbrStatus =>
  status === "sent" || status === "unknown" || status === "cancelled";

/** A bill's FBR state as a small pill; a button when `onClick` is given (opens the bill's FBR details). */
export function FbrBadge({ status, deleted = false, onClick }: { status: FbrStatus; deleted?: boolean; onClick?: () => void }) {
  const { t } = useTranslation("sales");
  const look = lookOf(status, deleted);
  const Icon = look.icon;
  const className = cn(
    "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-caption font-medium",
    look.className,
    onClick && "hover:underline",
  );
  const content = (
    <>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {t(`fbr.badge.${look.key}`)}
    </>
  );
  return onClick ? (
    <button
      type="button"
      className={className}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {content}
    </button>
  ) : (
    <span className={className}>{content}</span>
  );
}

/** Where each problem is fixed. */
function fixLink(p: FbrBillProblem): string | null {
  switch (p.code) {
    case "sellerTaxId":
      return "/settings/profile";
    case "sellerProvince":
    case "saleTypeDetails":
      return "/settings/tax";
    case "buyerTaxId":
      return p.partyId ? `/parties?party=${p.partyId}` : null;
    case "hsCode":
      return p.itemId ? `/items/${p.itemId}` : null;
    case "notTaxBill":
      return null;
  }
}

/** The bill drawer's FBR part: FBR's number, or why it hasn't gone and what to do (plans/research/fbr-integration.md §3). */
export function FbrBillPanel({
  saleId,
  fbr,
  deleted,
}: {
  saleId: string;
  fbr: NonNullable<SaleDetail["fbr"]>;
  deleted: boolean;
}) {
  const { t } = useTranslation(["sales", "settings", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const canAct = useCan("settings.manage");
  const canCancel = useCan("sales.void");
  const [cancelling, setCancelling] = React.useState(false);
  const [confirmResend, setConfirmResend] = React.useState(false);
  const [found, setFound] = React.useState<string | null>(null);
  const look = lookOf(fbr.status, deleted);
  const Icon = look.icon;

  const problems = useQuery({
    queryKey: ["fbr-bill-problems", saleId],
    queryFn: () => window.api.getFbrBillProblems(saleId),
    enabled: fbr.status === "failed",
  });
  const changed = () => invalidateBusinessData(queryClient);
  const resend = useMutation({
    mutationFn: () => window.api.resendFbrBill(saleId),
    onSuccess: () => {
      changed();
      setConfirmResend(false);
      toast.success(t(deleted ? "sales:fbr.notThere" : "sales:fbr.resent"));
    },
    onError: (e) => showError(e, t("sales:fbr.resendFailed")),
  });
  const markSent = useMutation({
    mutationFn: (fbrInvoiceNo: string) => window.api.markFbrBillSent({ saleId, fbrInvoiceNo }),
    onSuccess: () => {
      changed();
      setFound(null);
      toast.success(t("sales:fbr.markedSent"));
    },
  });

  const toFix = problems.data ?? [];
  const message =
    look.key === "sent"
      ? t("sales:fbr.sentOn", { date: formatDateTimeLabel(fbr.sentAt ?? 0) })
      : t(`sales:fbr.explain.${look.key === "toCancel" ? "toCancel" : fbr.status}`);

  return (
    <section aria-label={t("sales:fbr.title")} className={cn("flex flex-col gap-2 rounded-lg px-3 py-2.5", look.className)}>
      <p className="flex items-start gap-2 text-body font-medium">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {message}
      </p>
      {fbr.invoiceNo && (
        <p className="text-body text-neutral-700">
          {t("sales:fbr.number")} <span className="break-all font-mono font-medium text-neutral-900">{fbr.invoiceNo}</span>
        </p>
      )}
      {/* FBR's or the sender's last words, unless they only repeat our own problems (listed below, with fixes). */}
      {fbr.error && fbr.status !== "sent" && !toFix.some((p) => fbr.error!.includes(p.text)) && (
        <p className="whitespace-pre-line text-body text-neutral-700">{t("sales:fbr.lastReason", { reason: fbr.error })}</p>
      )}
      {/* What to fix on our side, from today's details (a fixed one drops off at once). */}
      {fbr.status === "failed" && toFix.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {toFix.map((p) => {
            const to = fixLink(p);
            return (
              <li key={`${p.code}-${p.text}`} className="text-body text-neutral-700">
                {p.text}{" "}
                {to && (
                  <Link to={to} className="whitespace-nowrap font-medium text-accent-700 hover:underline">
                    {t("settings:fbr.shop.fix")}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {canAct && fbr.status === "failed" && problems.isSuccess && toFix.length === 0 && (
        <div>
          <Button size="sm" variant="secondary" isLoading={resend.isPending} onClick={() => resend.mutate()}>
            {t("sales:fbr.sendAgain")}
          </Button>
        </div>
      )}
      {canAct && fbr.status === "unknown" && found === null && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setFound("")}>
            {t("sales:fbr.foundOnPortal")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            isLoading={resend.isPending}
            // A deleted bill has nothing to send again, so nothing to warn about.
            onClick={() => (deleted ? resend.mutate() : setConfirmResend(true))}
          >
            {t(deleted ? "sales:fbr.notOnPortalDeleted" : "sales:fbr.notOnPortal")}
          </Button>
        </div>
      )}
      {canCancel && fbr.status === "sent" && (
        <div>
          <Button size="sm" variant="secondary" onClick={() => setCancelling(true)}>
            {t("sales:fbr.cancel.open")}
          </Button>
        </div>
      )}
      {found !== null && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            markSent.mutate(found);
          }}
        >
          <Input
            label={t("sales:fbr.numberLabel")}
            hint={t("sales:fbr.numberHint")}
            value={found}
            onChange={(e) => setFound(e.target.value)}
            error={markSent.error ? ipcErrorMessage(markSent.error) : undefined}
            className="font-mono"
            autoFocus
          />
          <div className="flex gap-2">
            <Button size="sm" type="submit" isLoading={markSent.isPending} disabled={!found.trim()}>
              {t("common:save")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setFound(null)}>
              {t("common:cancel")}
            </Button>
          </div>
        </form>
      )}
      <FbrCancelDialog saleId={cancelling ? saleId : null} onClose={() => setCancelling(false)} />
      <ConfirmDialog
        open={confirmResend}
        onOpenChange={setConfirmResend}
        title={t("sales:fbr.confirmTitle")}
        description={t("sales:fbr.confirmText")}
        confirmLabel={t("sales:fbr.sendAgain")}
        isLoading={resend.isPending}
        onConfirm={() => resend.mutate()}
      />
    </section>
  );
}
