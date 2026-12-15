import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronUp } from "lucide-react";
import { SkeletonRows, cn } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { BillHistoryEvent } from "@business-suite/core";
import { formatDateLabel } from "../lib/date-range";
import { billTime } from "../lib/bill";
import { QueryView } from "./QueryStates";

/** What happened, in words: "Payment received · Rs 1,000 · Cash". */
function useEventLine() {
  const { t } = useTranslation("common");
  return (e: BillHistoryEvent): string => {
    switch (e.kind) {
      case "created":
        return t("billHistory.created", { amount: formatMoney(e.amount) });
      case "replaces":
        return t("billHistory.replaces", { number: e.number });
      case "payment":
        return t("billHistory.payment", { amount: formatMoney(e.amount), account: e.account });
      case "return":
        return t("billHistory.return", { number: e.number, amount: formatMoney(e.amount) });
      case "returnDeleted":
        return t("billHistory.returnDeleted", { number: e.number });
      case "edited":
        return e.number ? t("billHistory.edited", { number: e.number }) : t("billHistory.editedUnknown");
      case "voided":
        return t("billHistory.voided");
      case "khata":
        return t(e.linked ? "billHistory.khataLinked" : "billHistory.khata", { amount: formatMoney(e.amount) });
    }
  };
}

/**
 * "View history" on a sale or purchase (plans/research/bills.md): everything that happened to
 * the bill, newest first, with who and when. An edited sale links to the other bill.
 */
export function BillHistory({
  kind,
  id,
  defaultOpen = false,
  onOpenSale,
  className,
}: {
  kind: "sale" | "purchase";
  id: string;
  defaultOpen?: boolean;
  /** Opens a linked sale (the bill an edit replaced, or replaced it). */
  onOpenSale?: (saleId: string) => void;
  className?: string;
}) {
  const { t } = useTranslation("common");
  const [open, setOpen] = React.useState(defaultOpen);
  const query = useQuery({
    queryKey: [kind === "sale" ? "sales" : "purchases", "history", id],
    queryFn: () => (kind === "sale" ? window.api.getSaleHistory(id) : window.api.getPurchaseHistory(id)),
    enabled: open,
  });
  const line = useEventLine();
  return (
    <section className={cn("flex flex-col gap-2 border-t border-neutral-200 pt-3", className)}>
      <button
        type="button"
        aria-expanded={open}
        className="flex items-center gap-1 self-start text-body text-accent-600 hover:text-accent-700"
        onClick={() => setOpen((v) => !v)}
      >
        {t(open ? "billHistory.hide" : "billHistory.show")}
        {open ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
      </button>
      {open && (
        <QueryView query={query} compact loading={<SkeletonRows rows={2} columns={2} />}>
          {(events) => (
            <ol className="flex flex-col">
              {(events ?? []).map((e, i) => {
                const linked = (e.kind === "replaces" || e.kind === "edited") && e.saleId && onOpenSale ? e.saleId : null;
                return (
                  <li key={`${e.kind}:${e.at}:${i}`} className="flex gap-3 border-b border-neutral-100 py-2 last:border-0">
                    <span className="w-36 shrink-0 text-caption tabular-nums text-neutral-500">
                      {formatDateLabel(e.at)}, {billTime(e.at)}
                    </span>
                    <span className="flex min-w-0 flex-col text-body text-neutral-900">
                      <span>
                        {line(e)}
                        {linked && (
                          <>
                            {" "}
                            <button
                              type="button"
                              className="text-accent-600 underline-offset-2 hover:underline"
                              onClick={() => onOpenSale!(linked)}
                            >
                              {t("billHistory.open")}
                            </button>
                          </>
                        )}
                      </span>
                      {e.by && <span className="text-caption text-neutral-500">{t("billHistory.by", { name: e.by })}</span>}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </QueryView>
      )}
    </section>
  );
}
