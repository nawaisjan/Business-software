import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Barcode as BarcodeIcon, Printer, X } from "lucide-react";
import { Button, Card, Checkbox, EmptyState, Input, Select, cn } from "@business-suite/ui";
import { LABEL_SIZES, labelSizeMm, type LabelSize } from "@business-suite/core/client";
import type { ItemWithStock } from "@business-suite/core";
import { formatMoney } from "@business-suite/types";
import { ItemPicker } from "../components/ItemPicker";
import { useErrorToast } from "../lib/use-error-toast";
import { useDeviceSettings } from "../lib/device-settings";
import { usePrint } from "../lib/printing";
import { PageHeader } from "../components/PageHeader";
import { Barcode } from "../components/Barcode";

/** Most labels printed at once (one page each on a roll). */
const MAX_LABELS = 2000;

interface LabelRow {
  item: ItemWithStock;
  /** How many labels for this item. */
  qty: number;
}

function BarcodeLabel({
  code,
  header,
  name,
  price,
  size,
}: {
  code: string;
  header: string;
  name: string;
  price: string;
  size: LabelSize;
}) {
  const roll = labelSizeMm(size);
  return (
    <div
      className={cn(
        "label flex flex-col items-center justify-center gap-0.5 overflow-hidden text-center [&_svg]:max-w-full",
        roll ? "break-after-page p-1 leading-tight print:rounded-none print:border-0" : "w-56 p-3",
        "rounded border border-dashed border-neutral-300",
      )}
      style={roll ? { width: `${roll.width}mm`, height: `${roll.height}mm` } : undefined}
    >
      {header && <span className="text-caption text-neutral-700">{header}</span>}
      <Barcode
        value={code}
        width={roll && roll.width < 45 ? 1 : 1.5}
        height={roll ? Math.round(roll.height * 1.3) : 40}
        displayValue
        fontSize={roll ? 10 : 12}
        margin={roll ? 2 : 10}
      />
      {name && <span className="line-clamp-1 text-caption text-neutral-700">{name}</span>}
      {price && <span className="text-caption font-semibold text-neutral-900">{price}</span>}
    </div>
  );
}

/**
 * Barcode labels for one or many items (plans/research/items-and-stock.md "Barcode labels"):
 * opened from Items with the ticked items, or empty to add items here. Each item has its own
 * number of labels (1, or its stock); items without a code get one when printing.
 */
export function BarcodeGeneratorScreen() {
  const { t } = useTranslation(["barcode", "items", "common"]);
  const queryClient = useQueryClient();
  const showError = useErrorToast();
  const picked = (useLocation().state as { itemIds?: string[] } | null)?.itemIds;
  const [rows, setRows] = React.useState<LabelRow[]>([]);
  const [header, setHeader] = React.useState("");
  const [showName, setShowName] = React.useState(true);
  const [showPrice, setShowPrice] = React.useState(true);
  const device = useDeviceSettings();
  const [size, setSize] = React.useState<LabelSize | null>(null);
  const labelSize = size ?? device.labelSize;
  const roll = labelSizeMm(labelSize);
  const print = usePrint();
  const labelsRef = React.useRef<HTMLDivElement>(null);
  const [printWhenReady, setPrintWhenReady] = React.useState(false);

  const itemsQuery = useQuery({ queryKey: ["items", "labels"], queryFn: () => window.api.listItems() });
  // The items ticked on Items, once (later changes to the list are the user's).
  const seeded = React.useRef(false);
  React.useEffect(() => {
    if (seeded.current || !itemsQuery.data) return;
    seeded.current = true;
    if (picked) setRows(itemsQuery.data.filter((i) => picked.includes(i.id)).map((item) => ({ item, qty: 1 })));
  }, [itemsQuery.data, picked]);

  const total = rows.reduce((sum, r) => sum + r.qty, 0);
  const withoutCode = rows.filter((r) => !r.item.sku);
  const tooMany = total > MAX_LABELS;

  const addItem = (id: string) => {
    const item = itemsQuery.data?.find((i) => i.id === id);
    if (item && !rows.some((r) => r.item.id === id)) setRows([...rows, { item, qty: 1 }]);
  };
  const setQty = (id: string, qty: number) => setRows(rows.map((r) => (r.item.id === id ? { ...r, qty } : r)));
  const setAll = (qtyOf: (item: ItemWithStock) => number) => setRows(rows.map((r) => ({ ...r, qty: qtyOf(r.item) })));

  const codes = useMutation({
    mutationFn: () => window.api.assignItemCodes(withoutCode.map((r) => r.item.id)),
    onSuccess: (assigned) => {
      void queryClient.invalidateQueries({ queryKey: ["items"] });
      setRows(rows.map((r) => ({ ...r, item: { ...r.item, sku: assigned.find((a) => a.id === r.item.id)?.sku ?? r.item.sku } })));
      setPrintWhenReady(true);
    },
    onError: (e) => showError(e),
  });

  // Print once the new codes are on the labels.
  React.useEffect(() => {
    if (!printWhenReady) return;
    setPrintWhenReady(false);
    void print(labelsRef.current, "label", 1, labelSize);
  }, [printWhenReady, print, labelSize]);

  const handlePrint = () => (withoutCode.length > 0 ? codes.mutate() : void print(labelsRef.current, "label", 1, labelSize));
  const printable = rows.filter((r) => r.item.sku && r.qty > 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("barcode:title")}
        back={{ to: "/items", label: t("items:detail.back") }}
        actions={
          rows.length > 0 && (
            <Button size="sm" onClick={handlePrint} disabled={total === 0 || tooMany} isLoading={codes.isPending}>
              <Printer className="h-4 w-4" aria-hidden="true" />
              {t("barcode:printCount", { count: total })}
            </Button>
          )
        }
      />

      <div className="flex flex-col gap-4 print:hidden">
        <Card className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Select
            label={t("barcode:labelSize")}
            value={labelSize}
            onValueChange={(v) => setSize(v as LabelSize)}
            options={LABEL_SIZES.map((s) => ({ value: s, label: t(`barcode:sizes.${s}`) }))}
          />
          <Input
            label={t("barcode:header")}
            value={header}
            onChange={(e) => setHeader(e.target.value)}
            placeholder={t("barcode:headerPlaceholder")}
          />
          <div className="flex flex-col gap-2 sm:pt-7">
            <Checkbox label={t("barcode:showName")} checked={showName} onChange={(e) => setShowName(e.target.checked)} />
            <Checkbox label={t("barcode:showPrice")} checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} />
          </div>
        </Card>

        <Card className="flex flex-col gap-4 p-0">
          <div className="flex flex-wrap items-center gap-2 px-4 pt-4">
            <div className="min-w-[16rem] flex-1">
              <ItemPicker placeholder={t("barcode:searchPlaceholder")} onSelect={(item) => addItem(item.id)} />
            </div>
            {rows.length > 0 && (
              <>
                <Button variant="outline" size="sm" onClick={() => setAll(() => 1)}>
                  {t("barcode:oneEach")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setAll((i) => (i.isService ? 1 : Math.max(0, i.currentStock)))}
                >
                  {t("barcode:matchStock")}
                </Button>
              </>
            )}
          </div>

          {rows.length === 0 ? (
            <div className="px-4 pb-6">
              <EmptyState
                icon={BarcodeIcon}
                compact
                title={t("barcode:emptyState.title")}
                description={t("barcode:emptyState.description")}
              />
            </div>
          ) : (
            <ul className="divide-y divide-neutral-100 border-t border-neutral-100">
              {rows.map(({ item, qty }) => (
                <li key={item.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium text-neutral-900">{item.name}</span>
                    <span className="truncate text-caption text-neutral-500">
                      {item.sku ?? t("barcode:getsCode")} · {formatMoney(item.salePrice)}
                      {!item.isService && ` · ${t("barcode:inStock", { count: item.currentStock })}`}
                    </span>
                  </span>
                  <Input
                    aria-label={t("barcode:labelsFor", { name: item.name })}
                    type="number"
                    min={0}
                    max={MAX_LABELS}
                    value={qty}
                    onChange={(e) => setQty(item.id, Math.min(MAX_LABELS, Math.max(0, Math.floor(Number(e.target.value)) || 0)))}
                    className="w-20 text-end tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setRows(rows.filter((r) => r.item.id !== item.id))}
                    aria-label={t("barcode:remove", { name: item.name })}
                    className="rounded-full p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {rows.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 px-4 py-3 text-caption text-neutral-500">
              <span className={cn(tooMany && "font-medium text-danger-600")}>
                {tooMany ? t("barcode:tooMany", { max: MAX_LABELS }) : t("barcode:total", { count: total })}
              </span>
              {withoutCode.length > 0 && <span>{t("barcode:willGetCodes", { count: withoutCode.length })}</span>}
            </div>
          )}
        </Card>
      </div>

      {printable.length > 0 && !tooMany && (
        <div ref={labelsRef} className={cn("flex flex-wrap gap-4", roll && "print:block")}>
          {/* On a roll each label is its own page, exactly the label's size. */}
          {roll && <style>{`@page { size: ${roll.width}mm ${roll.height}mm; margin: 0; }`}</style>}
          {printable.flatMap(({ item, qty }) =>
            Array.from({ length: qty }, (_, i) => (
              <BarcodeLabel
                key={`${item.id}-${i}`}
                code={item.sku!}
                header={header}
                name={showName ? item.name : ""}
                price={showPrice ? formatMoney(item.salePrice) : ""}
                size={labelSize}
              />
            )),
          )}
        </div>
      )}
    </div>
  );
}
