import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Printer, ReceiptText, Undo2 } from "lucide-react";
import { Button, Drawer, EmptyState, SkeletonList, cn } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { SaleReportRow } from "@business-suite/core";
import { QueryView } from "../../components/QueryStates";
import { presetRange } from "@business-suite/core/client";
import { formatTimeLabel } from "../../lib/date-range";
import { useCan } from "../../lib/use-can";

/**
 * Today's bills, newest first, without leaving the register (Odoo's orders list, Lightspeed's
 * sales history): open one to see and reprint it, or start a return. A cashier sees only the
 * bills they rang up (the server's rule for `salesList`).
 */
export function RecentSales({
  open,
  onOpenChange,
  onOpenBill,
  onReturn,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenBill: (saleId: string) => void;
  /** A bill to return, or null to look one up (or return without one). */
  onReturn: (saleId: string | null) => void;
}) {
  const { t } = useTranslation(["pos", "common"]);
  const canReturn = useCan("sales.return");
  // The financial-year start doesn't matter for "today".
  const today = presetRange("today", Date.now(), 1);
  const query = useQuery({
    queryKey: ["sales", "pos-recent", today.start],
    queryFn: () => window.api.listSales(today.start, today.end),
    enabled: open,
  });

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t("pos:recent.title")}
      bodyClassName="p-0"
      footer={
        canReturn && (
          <Button variant="outline" className="w-full" onClick={() => onReturn(null)}>
            <Undo2 className="h-4 w-4" aria-hidden="true" />
            {t("pos:recent.findBill")}
          </Button>
        )
      }
    >
      <QueryView query={query} loading={<SkeletonList rows={6} className="p-5" />}>
        {(result) =>
          result.rows.length === 0 ? (
            <EmptyState compact icon={ReceiptText} title={t("pos:recent.emptyTitle")} description={t("pos:recent.emptyHint")} />
          ) : (
            <ul className="divide-y divide-neutral-100">
              {result.rows.map((sale) => (
                <Row
                  key={sale.id}
                  sale={sale}
                  onOpen={() => onOpenBill(sale.id)}
                  onReturn={canReturn ? () => onReturn(sale.id) : undefined}
                />
              ))}
            </ul>
          )
        }
      </QueryView>
    </Drawer>
  );
}

function Row({ sale, onOpen, onReturn }: { sale: SaleReportRow; onOpen: () => void; onReturn?: () => void }) {
  const { t } = useTranslation(["pos", "common"]);
  const voided = !!sale.voidedAt;
  return (
    <li className="flex items-center gap-2 px-5 py-3">
      <button
        type="button"
        onClick={onOpen}
        className="-mx-2 flex min-w-0 flex-1 items-center justify-between gap-3 rounded-lg px-2 py-1 text-start hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
      >
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-body font-medium text-neutral-900">{sale.partyName ?? t("common:walkInCustomer")}</span>
          <span className="text-caption text-neutral-500">
            {sale.invoiceNumber} · {formatTimeLabel(sale.date)}
            {voided && ` · ${t("pos:recent.voided")}`}
          </span>
        </span>
        <span
          className={cn(
            "shrink-0 text-body font-semibold tabular-nums",
            voided ? "text-neutral-400 line-through" : "text-neutral-900",
          )}
        >
          {formatMoney(sale.total)}
        </span>
      </button>
      <Button
        variant="ghost"
        size="sm"
        className="h-9 w-9 shrink-0 px-0 text-neutral-500"
        onClick={onOpen}
        aria-label={t("pos:recent.reprint", { number: sale.invoiceNumber })}
      >
        <Printer className="h-4 w-4" aria-hidden="true" />
      </Button>
      {onReturn && (
        <Button
          variant="ghost"
          size="sm"
          className="h-9 w-9 shrink-0 px-0 text-neutral-500"
          disabled={voided}
          onClick={onReturn}
          aria-label={t("pos:recent.return", { number: sale.invoiceNumber })}
        >
          <Undo2 className="h-4 w-4" aria-hidden="true" />
        </Button>
      )}
    </li>
  );
}
