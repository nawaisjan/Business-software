import { useTranslation } from "react-i18next";
import { Printer } from "lucide-react";
import { Button, Card, Skeleton, SkeletonRows, cn, useIsPhone } from "@business-suite/ui";
import { formatMoney, type PaymentStatus } from "@business-suite/types";
import type { SaleDetail } from "@business-suite/core";
import { BillHistory } from "../../components/BillHistory";
import { BillMeta, BillMetaRow } from "../../components/BillFields";
import { CELL, EXTRA, useItemDetails, useLineColumns } from "../../components/BillLines";
import { BILL_PAGE, BillSummary, BillTotals } from "../../components/BillTotals";
import { SaleNotices } from "../../components/DocumentDrawers";
import { MoreMenu, PageHeader, type MoreMenuItem } from "../../components/PageHeader";
import { billDateLine, LineBatches, LineDiscount } from "../../components/BillParts";
import { billFromSale, type Bill } from "../../lib/bill";
import { formatDateLabel } from "../../lib/date-range";
import { useCan } from "../../lib/use-can";
import type { SaleActions } from "./use-sale-actions";

/**
 * A saved sale, opened from the Sales list (plans/research/sale-screen.md "Details page"): the Sale
 * screen's own layout with nothing to type in, and what can be done with the sale in the header.
 */
export function SaleDetailPage({
  sale,
  actions,
  editing,
  historyOpen,
  onPrint,
  onOpenSale,
  onClose,
}: {
  /** Missing while it loads. */
  sale: SaleDetail | undefined;
  actions: SaleActions | undefined;
  /** Edit was pressed and the Sale screen is being filled. */
  editing: boolean;
  historyOpen: boolean;
  onPrint: () => void;
  /** Opens a linked sale from the history (an edit's other half). */
  onOpenSale: (saleId: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(["sales", "common"]);
  const edit = actions?.edit;
  return (
    <div className={BILL_PAGE}>
      <PageHeader
        title={sale ? t("sales:detail.title", { invoiceNumber: sale.invoiceNumber }) : t("common:loading")}
        back={{ label: t("sales:backToList"), onClick: onClose }}
        actions={
          sale && (
            <>
              <MoreMenu items={[edit?.disabled && edit, ...(actions?.others ?? [])]} />
              <ActionButton action={actions?.returnItems} />
              {!edit?.disabled && <ActionButton action={edit} isLoading={editing} />}
              <Button size="sm" onClick={onPrint}>
                <Printer className="h-4 w-4" aria-hidden="true" />
                {t("common:print")}
              </Button>
            </>
          )
        }
      />
      {sale ? (
        <SaleBody sale={sale} collect={actions?.collect} historyOpen={historyOpen} onOpenSale={onOpenSale} />
      ) : (
        <Card className="flex flex-col gap-4" aria-busy="true">
          <Skeleton className="h-10 w-64" />
          <SkeletonRows rows={4} columns={5} />
        </Card>
      )}
    </div>
  );
}

function ActionButton({ action, isLoading }: { action: MoreMenuItem | undefined; isLoading?: boolean }) {
  if (!action) return null;
  return (
    <Button variant="outline" size="sm" onClick={action.onSelect} isLoading={isLoading}>
      {action.icon && <action.icon className="h-4 w-4" aria-hidden="true" />}
      {action.label}
    </Button>
  );
}

function SaleBody({
  sale,
  collect,
  historyOpen,
  onOpenSale,
}: {
  sale: SaleDetail;
  collect: MoreMenuItem | undefined;
  historyOpen: boolean;
  onOpenSale: (saleId: string) => void;
}) {
  const { t } = useTranslation(["sales", "common"]);
  const canSeeHistory = useCan("parties.view");
  const bill = billFromSale(sale);
  const value = "text-end text-body font-medium text-neutral-900";
  return (
    <>
      <SaleNotices sale={sale} />
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start gap-4">
          <div className="flex min-w-64 max-w-md flex-1 flex-col gap-1">
            <p className="text-body text-neutral-600">{t("sales:customer")}</p>
            <p dir="auto" className="break-words text-headline text-neutral-900">
              {sale.partyName ?? t("common:walkInCustomer")}
            </p>
            {sale.partyPhone && (
              <p dir="ltr" className="text-body tabular-nums text-neutral-500 rtl:text-end">
                {sale.partyPhone}
              </p>
            )}
            {!sale.voidedAt && <StatusPill status={sale.paymentStatus as PaymentStatus} />}
          </div>
          <BillMeta>
            <BillMetaRow label={t("sales:invoiceNo")}>
              <p className={cn(value, "tabular-nums")}>{sale.invoiceNumber}</p>
            </BillMetaRow>
            <BillMetaRow label={t("common:date")}>
              <p className={value}>{billDateLine(bill)}</p>
            </BillMetaRow>
            {sale.dueDate && !!sale.owed && (
              <BillMetaRow label={t("sales:dueDate")}>
                <p className={value}>{formatDateLabel(sale.dueDate)}</p>
              </BillMetaRow>
            )}
            {sale.cashierName && (
              <BillMetaRow label={t("sales:detail.soldBy")}>
                <p dir="auto" className={value}>
                  {sale.cashierName}
                </p>
              </BillMetaRow>
            )}
          </BillMeta>
        </div>

        <SoldLines sale={sale} lines={bill.lines} />

        <BillSummary
          aside={
            canSeeHistory && (
              <BillHistory kind="sale" id={sale.id} defaultOpen={historyOpen} onOpenSale={onOpenSale} className="border-0 pt-0" />
            )
          }
          actions={null}
        >
          <BillTotals
            totals={{
              subtotal: sale.subtotal,
              discountAmount: sale.discount,
              taxAmount: sale.tax,
              furtherTax: sale.furtherTax,
              advanceTax: sale.advanceTax,
              charges: sale.charges,
              total: sale.total,
            }}
            taxMode={{ pricesIncludeTax: !!sale.pricesIncludeTax }}
            chargesLabel={sale.chargesLabel}
          />
          {!sale.voidedAt && <MoneyRows sale={sale} collect={collect} />}
        </BillSummary>
      </Card>
    </>
  );
}

const STATUS_CLASS: Record<PaymentStatus, string> = {
  paid: "bg-success-50 text-success-700",
  partial: "bg-warning-50 text-warning-800",
  unpaid: "bg-danger-50 text-danger-700",
};

function StatusPill({ status }: { status: PaymentStatus }) {
  const { t } = useTranslation("common");
  return (
    <span className={cn("mt-1 self-start rounded-full px-2.5 py-0.5 text-caption font-medium", STATUS_CLASS[status])}>
      {t(`paymentStatus.${status}`)}
    </span>
  );
}

/** Under the total: how it was paid, what came back, and what's still owed (with the button to collect it). */
function MoneyRows({ sale, collect }: { sale: SaleDetail; collect: MoreMenuItem | undefined }) {
  const { t } = useTranslation(["sales", "common"]);
  const rows = [
    ...sale.payments.map((p) => ({
      label: t(p.amount > 0 ? "sales:detail.paid" : "sales:detail.paidBack", { account: p.accountName }),
      paisa: Math.abs(p.amount),
    })),
    { label: t("sales:detail.credit"), paisa: sale.exchangeCredit },
    { label: t("sales:detail.returned"), paisa: sale.returned },
  ].filter((r) => r.paisa > 0);
  const owed = sale.owed ?? 0;
  if (rows.length === 0 && !owed) return null;
  return (
    <div className="flex flex-col gap-1.5 text-body text-neutral-600">
      {rows.map((r) => (
        <div key={r.label} className="flex justify-between gap-3">
          <span>{r.label}</span>
          <span className="tabular-nums text-neutral-900">{formatMoney(r.paisa)}</span>
        </div>
      ))}
      {owed > 0 && (
        <div className="flex justify-between gap-3 font-semibold text-danger-600">
          <span>{t("common:billOwed")}</span>
          <span className="tabular-nums">{formatMoney(owed)}</span>
        </div>
      )}
      {collect && (
        <Button variant="outline" onClick={collect.onSelect} className="mt-2">
          {collect.icon && <collect.icon className="h-4 w-4" aria-hidden="true" />}
          {collect.label}
        </Button>
      )}
    </div>
  );
}

/** The items sold, as the Sale screen's table shows them (the shop's extra fields too); cards on phones. */
function SoldLines({ sale, lines }: { sale: SaleDetail; lines: Bill["lines"] }) {
  const { t } = useTranslation(["common", "pos"]);
  const isPhone = useIsPhone();
  const columns = useLineColumns();
  const details = useItemDetails(!isPhone && (columns.code || columns.category));
  const anyDiscount = lines.some((l) => l.discount);
  const detailOf = (i: number) => (sale.lines[i]!.lineName ? undefined : details.get(sale.lines[i]!.itemId));
  const description = (line: Bill["lines"][number]) => (
    <>
      {line.description && (
        <span dir="auto" className="block break-words text-caption text-neutral-500">
          {line.description}
        </span>
      )}
      <LineBatches line={line} t={t} className="text-neutral-500" />
    </>
  );

  if (isPhone)
    return (
      <ul className="flex flex-col gap-2">
        {lines.map((line, i) => (
          <li key={i} className="flex flex-col gap-0.5 rounded-xl border border-neutral-200 bg-white p-3 text-body">
            <span className="flex items-start justify-between gap-3">
              <span dir="auto" className="min-w-0 break-words font-medium text-neutral-900">
                {line.name}
              </span>
              <span className="shrink-0 font-semibold tabular-nums text-neutral-900">{formatMoney(line.amount)}</span>
            </span>
            {description(line)}
            <span className="text-caption tabular-nums text-neutral-600">
              {line.qty}
              {line.unit && ` ${line.unit}`} × {formatMoney(line.unitPrice)}
            </span>
            <LineDiscount line={line} t={t} className="text-neutral-600" />
          </li>
        ))}
      </ul>
    );

  const end = "text-end tabular-nums";
  return (
    <div className="overflow-hidden rounded-lg border border-neutral-200">
      <table className="w-full table-fixed text-body">
        <thead>
          <tr className="border-b border-neutral-200 bg-neutral-50 text-micro uppercase tracking-wide text-neutral-500 [&>th]:px-2 [&>th]:py-2 [&>th]:font-semibold">
            <th scope="col" className="w-11 text-center">
              #
            </th>
            <th scope="col" className="text-start">
              {t("pos:cart.item")}
            </th>
            {columns.code && (
              <th scope="col" className={cn("w-36 text-start", EXTRA)}>
                {t("billLines.code")}
              </th>
            )}
            {columns.category && (
              <th scope="col" className={cn("w-32 text-start", EXTRA)}>
                {t("billLines.category")}
              </th>
            )}
            <th scope="col" className="w-28 text-start">
              {t("pos:cart.unit")}
            </th>
            <th scope="col" className="w-32 text-end">
              {t("pos:cart.price")}
            </th>
            <th scope="col" className="w-20 text-end">
              {t("pos:cart.qty")}
            </th>
            {anyDiscount && (
              <th scope="col" className="w-28 text-end">
                {t("discount")}
              </th>
            )}
            <th scope="col" className="w-36 !pe-4 text-end">
              {t("total")}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100 [&_td]:py-2.5">
          {lines.map((line, i) => (
            <tr key={i}>
              <td className={cn(CELL, "text-center text-caption tabular-nums text-neutral-400")}>{i + 1}</td>
              <td className={CELL}>
                <span dir="auto" className="break-words font-medium text-neutral-900">
                  {line.name}
                </span>
                {description(line)}
              </td>
              {columns.code && <td className={cn(CELL, EXTRA, "truncate text-neutral-600")}>{detailOf(i)?.code ?? "—"}</td>}
              {columns.category && (
                <td className={cn(CELL, EXTRA, "truncate text-neutral-600")}>{detailOf(i)?.category ?? "—"}</td>
              )}
              <td className={cn(CELL, "truncate text-neutral-600")}>{line.unit ?? "—"}</td>
              <td className={cn(CELL, end)}>{formatMoney(line.unitPrice)}</td>
              <td className={cn(CELL, end)}>{line.qty}</td>
              {anyDiscount && <td className={cn(CELL, end)}>{line.discount ? `−${formatMoney(line.discount)}` : "—"}</td>}
              <td className={cn(CELL, end, "pe-4 font-semibold text-neutral-900")}>{formatMoney(line.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
