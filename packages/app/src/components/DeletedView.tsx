import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { RotateCcw } from "lucide-react";
import { Button, type DataTableColumn } from "@business-suite/ui";
import type { DeleteReason } from "@business-suite/types";
import { formatDateTimeLabel } from "../lib/date-range";
import { useCan } from "../lib/use-can";
import { useDeleteReasonText } from "./DeleteDialog";

/**
 * The Deleted view of a list (plans/research/bills.md "Deleted bills"): ⋯ → Deleted opens it as
 * ?view=deleted (also the bell's link). Who deleted what is a report: reports.view only.
 */
export function useDeletedView() {
  const canSee = useCan("reports.view");
  const [params, setParams] = useSearchParams();
  return {
    canSee,
    on: canSee && params.get("view") === "deleted",
    show: (on: boolean) => setParams(on ? { view: "deleted" } : {}, { replace: true }),
  };
}

/** The line over a Deleted view: what these are, and the way back to the list. */
export function DeletedViewNote({ note, backLabel, onBack }: { note: string; backLabel: string; onBack: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-neutral-100 px-4 py-2.5 text-body text-neutral-700">
      {note}
      <Button variant="ghost" size="sm" onClick={onBack}>
        {backLabel}
      </Button>
    </div>
  );
}

/** Over a form filled from a deleted entry: what it is, and a way to start empty instead. */
export function RemakingBanner({ text, onStartEmpty }: { text: string; onStartEmpty: () => void }) {
  const { t } = useTranslation("common");
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-info-200 bg-info-50 px-4 py-3 text-body text-info-800"
    >
      <span>{text}</span>
      <Button variant="outline" size="sm" className="shrink-0" onClick={onStartEmpty}>
        {t("deletedView.startEmpty")}
      </Button>
    </div>
  );
}

interface Deleted {
  byName: string | null;
  reason: DeleteReason | null;
  note: string | null;
}

/** "Deleted by" (name and time) and "Why" columns; a phone card shows the name and reason only. */
export function useDeletedColumns<T>(deletedOf: (row: T) => Deleted | null | undefined, at: (row: T) => number | null) {
  const { t } = useTranslation("common");
  const reasonText = useDeleteReasonText();
  const columns: DataTableColumn<T>[] = [
    {
      key: "deletedBy",
      header: t("deletedView.deletedBy"),
      render: (r) => (
        <span className="flex flex-col">
          {deletedOf(r)?.byName ?? "—"}
          {at(r) != null && <span className="text-caption text-neutral-500">{formatDateTimeLabel(at(r)!)}</span>}
        </span>
      ),
      // A phone card's line is short: the time and note are on the entry itself.
      mobileRender: (r) => deletedOf(r)?.byName ?? "—",
      mobile: "labelled",
    },
    {
      key: "why",
      header: t("deletedView.why"),
      render: (r) => reasonText(deletedOf(r)?.reason ?? null, deletedOf(r)?.note ?? null),
      mobileRender: (r) => reasonText(deletedOf(r)?.reason ?? null, null),
      mobile: "labelled",
    },
  ];
  return columns;
}

/** The row's action: "Made again as …" once it was brought back, else Bring back (if allowed). */
export function BringBackCell({
  madeAgain,
  canBringBack,
  isLoading,
  onBringBack,
}: {
  /** Set once it was made again: "Made again as A-000003". */
  madeAgain: string | null;
  canBringBack: boolean;
  isLoading?: boolean;
  onBringBack: () => void;
}) {
  const { t } = useTranslation("common");
  if (madeAgain) return <span className="text-caption text-neutral-500">{madeAgain}</span>;
  if (!canBringBack) return null;
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={(e) => {
        e.stopPropagation();
        onBringBack();
      }}
      isLoading={isLoading}
    >
      <RotateCcw className="h-4 w-4" aria-hidden="true" />
      {t("deletedView.bringBack")}
    </Button>
  );
}
