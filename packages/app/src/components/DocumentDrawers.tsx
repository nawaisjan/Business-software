import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { FileText } from "lucide-react";
import { Drawer, EmptyState, Skeleton, SkeletonRows, cn } from "@business-suite/ui";
import { formatMoney, type DeleteReason } from "@business-suite/types";
import type { SaleDetail, PurchaseDetail } from "@business-suite/core";
import { formatDateLabel, formatDateTimeLabel } from "../lib/date-range";
import { useDeleteReasonText } from "./DeleteDialog";
import { QueryView, type QueryLike } from "./QueryStates";
import { PackNote } from "../lib/line-packs";
import { BillHistory } from "./BillHistory";
import { deletedBillAtFbr, FbrBillPanel } from "./FbrBill";

/** Side drawers showing one sale or purchase bill (khata history, Purchases page). */

/** Placeholder for the sale/purchase detail drawers while their document loads. */
function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="flex justify-between">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-32" />
        </div>
      ))}
      <SkeletonRows rows={3} columns={3} />
    </div>
  );
}

/**
 * Drawer shell shared by the sale and purchase details: loading, error, "no longer exists"
 * (the document was deleted since the khata was loaded) and the document itself.
 */
function DocumentDrawer<T>({
  open,
  title,
  query,
  notFoundTitle,
  notFoundDescription,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  query: QueryLike & { data: T | null | undefined };
  notFoundTitle: string;
  notFoundDescription: string;
  onClose: () => void;
  children: (doc: T) => React.ReactNode;
}) {
  return (
    <Drawer open={open} onOpenChange={(next) => !next && onClose()} title={title}>
      {open && (
        <QueryView query={query} compact loading={<DetailSkeleton />}>
          {(doc) =>
            doc ? (
              <div className="flex flex-col gap-4">{children(doc)}</div>
            ) : (
              <EmptyState compact icon={FileText} title={notFoundTitle} description={notFoundDescription} />
            )
          }
        </QueryView>
      )}
    </Drawer>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between text-body">
      <span className="text-neutral-500">{label}</span>
      <span className="text-neutral-900">{children}</span>
    </div>
  );
}

function DocumentLinesTable({
  lines,
  kind,
}: {
  lines: {
    itemName: string;
    description: string | null;
    qty: number;
    lineTotal: number;
    itemDiscount: number;
    unitName: string | null;
    unitFactor: number;
  }[];
  kind: "sold" | "bought";
}) {
  const { t } = useTranslation(["invoice", "common"]);
  return (
    <table className="w-full text-body">
      <thead>
        <tr className="border-b border-neutral-200 text-caption text-neutral-500">
          <th className="py-2 text-start">{t("item")}</th>
          <th className="py-2 text-end">{t("qty")}</th>
          <th className="py-2 text-end">{t("amount")}</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line, i) => (
          <tr key={i} className="border-b border-neutral-100">
            <td className="py-2">
              {line.itemName}
              {line.description && <span className="block text-caption text-neutral-500">{line.description}</span>}
              <PackNote qty={line.qty} unitName={line.unitName} unitFactor={line.unitFactor} kind={kind} />
              {line.itemDiscount > 0 && (
                <span className="block text-caption text-neutral-500">
                  {t("common:discount")} -{formatMoney(line.itemDiscount)}
                </span>
              )}
            </td>
            <td className="py-2 text-end">{line.qty}</td>
            <td className="py-2 text-end">{formatMoney(line.lineTotal)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What's still owed on a customer's or supplier's bill, under its total. */
function OwedRow({ owed }: { owed: number | null }) {
  const { t } = useTranslation("common");
  if (owed === null) return null;
  return owed > 0 ? (
    <TotalRow label={t("billOwed")} value={formatMoney(owed)} />
  ) : (
    <TotalRow label={t("billPaidInFull")} value="" />
  );
}

/** A deleted bill's red stamp: who deleted it, when and why, and what happened since (`footnote`). */
function DeletedStamp({
  title,
  deleted,
  at,
  footnote,
}: {
  title: string;
  deleted: { byName: string | null; reason: DeleteReason | null; note: string | null };
  at: number | null;
  footnote: string;
}) {
  const { t } = useTranslation("sales");
  const reasonText = useDeleteReasonText();
  return (
    <div role="note" className="rounded-lg border border-danger-200 bg-danger-50 px-3 py-2 text-body text-danger-800">
      <p className="font-semibold">{title}</p>
      <p>
        {t("deleted.stampBy", { name: deleted.byName ?? "—", when: at ? formatDateTimeLabel(at) : "—" })}
        {" · "}
        {reasonText(deleted.reason, deleted.note)}
      </p>
      <p className="text-caption">{footnote}</p>
    </div>
  );
}

/** "Made again from a deleted …", "Edited: replaced by …" over a bill. */
function InfoNote({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg bg-info-50 px-3 py-2 text-body text-info-800">{children}</p>;
}

/** What became of a sale: deleted (who, why), replaced by its edit, made again from a deleted bill, and its state at FBR. */
export function SaleNotices({ sale }: { sale: SaleDetail }) {
  const { t } = useTranslation(["sales", "common"]);
  return (
    <>
      {sale.deleted ? (
        <DeletedStamp
          title={t("sales:deleted.stamp")}
          deleted={sale.deleted}
          at={sale.voidedAt}
          footnote={
            sale.deleted.remadeAs
              ? t("sales:deleted.madeAgainAs", { invoiceNumber: sale.deleted.remadeAs })
              : t("sales:deleted.stampNote")
          }
        />
      ) : (
        sale.voidedAt && <InfoNote>{t("common:billHistory.editedUnknown")}</InfoNote>
      )}
      {sale.remadeFrom && <InfoNote>{t("sales:deleted.madeAgainFrom", { invoiceNumber: sale.remadeFrom })}</InfoNote>}
      {sale.fbr && (!sale.voidedAt || deletedBillAtFbr(sale.fbr.status)) && (
        <FbrBillPanel key={`fbr-${sale.id}`} saleId={sale.id} fbr={sale.fbr} deleted={!!sale.voidedAt} />
      )}
    </>
  );
}

/** Right-aligned totals under the lines; the last row (`grand`) is the document total. */
function TotalRow({ label, value, grand }: { label: string; value: string; grand?: boolean }) {
  return (
    <div
      className={cn(
        "flex min-w-48 justify-between gap-6 whitespace-nowrap",
        grand ? "text-headline text-neutral-900" : "text-body text-neutral-500",
      )}
    >
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

const TOTALS_CLASS = "flex flex-col items-end gap-1 border-t border-neutral-200 pt-3";

export function SaleDetailDrawer({ saleId: requestedId, onClose }: { saleId: string | null; onClose: () => void }) {
  const { t } = useTranslation(["parties", "invoice", "common", "sales"]);
  // The history can open a linked bill (an edit's other half) in the same drawer.
  const [saleId, setSaleId] = React.useState(requestedId);
  React.useEffect(() => setSaleId(requestedId), [requestedId]);
  const detailQuery = useQuery<SaleDetail | null>({
    queryKey: ["sales", "detail", saleId],
    queryFn: () => window.api.getSaleDetail(saleId!),
    enabled: !!saleId,
  });

  return (
    <DocumentDrawer
      open={saleId !== null}
      title={t("parties:saleDetail.title")}
      query={detailQuery}
      notFoundTitle={t("parties:saleDetail.notFoundTitle")}
      notFoundDescription={t("parties:saleDetail.notFoundDescription")}
      onClose={onClose}
    >
      {(sale) => (
        <>
          <SaleNotices sale={sale} />
          <DetailRow label={t("parties:saleDetail.invoiceNumber")}>
            <span className="font-medium">{sale.invoiceNumber}</span>
          </DetailRow>
          <DetailRow label={t("common:date")}>{formatDateLabel(sale.date)}</DetailRow>
          {sale.partyName && <DetailRow label={t("invoice:billTo")}>{sale.partyName}</DetailRow>}
          <DocumentLinesTable lines={sale.lines} kind="sold" />
          <div className={TOTALS_CLASS}>
            <TotalRow label={t("common:subtotal")} value={formatMoney(sale.subtotal)} />
            {sale.discount > 0 && <TotalRow label={t("common:discount")} value={`-${formatMoney(sale.discount)}`} />}
            {sale.tax > 0 && !sale.pricesIncludeTax && <TotalRow label={t("common:tax")} value={formatMoney(sale.tax)} />}
            {sale.charges > 0 && (
              <TotalRow label={sale.chargesLabel || t("common:billCharges.label")} value={formatMoney(sale.charges)} />
            )}
            <TotalRow grand label={t("common:total")} value={formatMoney(sale.total)} />
            <OwedRow owed={sale.owed} />
            {sale.tax > 0 && sale.pricesIncludeTax && (
              <p className="text-end text-caption text-neutral-500">
                {t("common:includesSalesTax", { amount: formatMoney(sale.tax) })}
              </p>
            )}
          </div>
          <BillHistory key={sale.id} kind="sale" id={sale.id} defaultOpen={saleId !== requestedId} onOpenSale={setSaleId} />
        </>
      )}
    </DocumentDrawer>
  );
}

export function PurchaseDetailDrawer({ purchaseId, onClose }: { purchaseId: string | null; onClose: () => void }) {
  const { t } = useTranslation(["parties", "purchases", "common"]);
  const detailQuery = useQuery<PurchaseDetail | null>({
    queryKey: ["purchases", "detail", purchaseId],
    queryFn: () => window.api.getPurchaseDetail(purchaseId!),
    enabled: !!purchaseId,
  });

  return (
    <DocumentDrawer
      open={purchaseId !== null}
      title={t("parties:purchaseDetail.title")}
      query={detailQuery}
      notFoundTitle={t("parties:purchaseDetail.notFoundTitle")}
      notFoundDescription={t("parties:purchaseDetail.notFoundDescription")}
      onClose={onClose}
    >
      {(purchase) => (
        <>
          {purchase.deleted && (
            <DeletedStamp
              title={t("purchases:deleted.stamp")}
              deleted={purchase.deleted}
              at={purchase.voidedAt}
              footnote={t(purchase.deleted.remadeAsId ? "purchases:deleted.madeAgain" : "purchases:deleted.stampNote")}
            />
          )}
          {purchase.remadeFromId && <InfoNote>{t("purchases:deleted.madeAgainFrom")}</InfoNote>}
          {purchase.billNumber && (
            <DetailRow label={t("parties:purchaseDetail.billNumber")}>
              <span className="font-medium">{purchase.billNumber}</span>
            </DetailRow>
          )}
          <DetailRow label={t("common:date")}>{formatDateLabel(purchase.date)}</DetailRow>
          {purchase.partyName && <DetailRow label={t("parties:purchaseDetail.supplier")}>{purchase.partyName}</DetailRow>}
          {purchase.notes && <DetailRow label={t("common:notes")}>{purchase.notes}</DetailRow>}
          <DocumentLinesTable lines={purchase.lines} kind="bought" />
          <div className={TOTALS_CLASS}>
            {purchase.discount > 0 && <TotalRow label={t("common:discount")} value={`-${formatMoney(purchase.discount)}`} />}
            {purchase.tax > 0 && !purchase.pricesIncludeTax && (
              <TotalRow label={t("common:tax")} value={formatMoney(purchase.tax)} />
            )}
            {purchase.charges > 0 && (
              <TotalRow label={purchase.chargesLabel || t("common:billCharges.label")} value={formatMoney(purchase.charges)} />
            )}
            <TotalRow grand label={t("common:total")} value={formatMoney(purchase.total)} />
            <OwedRow owed={purchase.owed} />
            {purchase.tax > 0 && purchase.pricesIncludeTax && (
              <p className="text-end text-caption text-neutral-500">
                {t("common:includesSalesTax", { amount: formatMoney(purchase.tax) })}
              </p>
            )}
          </div>
          <BillHistory key={purchase.id} kind="purchase" id={purchase.id} />
        </>
      )}
    </DocumentDrawer>
  );
}
