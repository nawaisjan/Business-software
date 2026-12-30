import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CirclePlus, Trash2 } from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  cn,
  useIsPhone,
} from "@business-suite/ui";
import type { ItemUnitResult } from "@business-suite/core";
import { LINE_DESCRIPTION_MAX } from "@business-suite/core/client";
import { formatMoney, toPaisa } from "@business-suite/types";
import type { BillDiscountValue } from "../lib/bill-discount";
import { billSettingsOf } from "../lib/bill-settings";
import { useItemList, useUnitDecimals } from "../lib/item-lists";
import { LinePackSwitch, factorOf, type PackedLine } from "../lib/line-packs";
import { useCan } from "../lib/use-can";
import { useErrorToast } from "../lib/use-error-toast";
import { DiscountInput } from "./DiscountInput";
import { LinePriceInput } from "./LinePriceInput";
import { LineUnitPicker } from "./LineUnitPicker";
import { QtyStepper } from "./QtyStepper";

interface BillLine extends PackedLine {
  rowId: string;
  itemId: string;
  name: string;
  /** The item's own unit; missing on drafts from before it was kept. */
  unitId?: string | null;
  unitName: string | null;
  /** The line's own note; unset = none. */
  description?: string;
  /** The line's own discount, before the bill discount; unset = none. */
  discount?: BillDiscountValue;
  /** A line with its own name, sold as "Other item": no code or category of its own. */
  custom?: boolean;
}

interface LineProps<L extends BillLine> {
  line: L;
  /** Rupees per base unit. */
  price: number;
  /** The line's total in paisa, after its own discount. */
  amount: number;
  onQty: (displayQty: number) => void;
  onPack: (packingId: string | null) => void;
  /** A unit was just saved on the item. */
  onUnit: (unit: ItemUnitResult) => void;
  onPrice: (price: number) => void;
  onDescription: (description: string) => void;
  /** Left out: this person may not give discounts, so the field isn't shown. */
  onDiscount?: (discount: BillDiscountValue) => void;
  onRemove: () => void;
  labels: { qty: string; price: string; remove: string };
  /** Why the price can't be changed (a cashier without the discount permission). */
  priceLocked?: string;
  /** The ⓘ cost tip shown beside the name (Sale only, when switched on). */
  costTip?: React.ReactNode;
  /** More boxes for this line, under its name (a purchase line's batch and expiry). */
  below?: React.ReactNode;
}

/**
 * The items of a bill being entered (Sale, Purchase), with the search box that adds them.
 * Wider screens: one table, a row per item, totals under it; the shop picks extra columns in the
 * ⊕ menu. Phones (plans/research/mobile-web.md): a card per item.
 */
export function BillLines<L extends BillLine>({
  lines,
  line: propsOf,
  picker,
  priceTitle,
}: {
  lines: L[];
  /** What one line shows and does. */
  line: (line: L, index: number) => Omit<LineProps<L>, "line">;
  /** The ItemPicker. */
  picker: React.ReactNode;
  /** The price column's title: "Price" on a sale, "Cost" on a purchase. */
  priceTitle: string;
}) {
  const isPhone = useIsPhone();
  const columns = useLineColumns();
  const rows = lines.map((line, i) => ({ line, ...propsOf(line, i) }));
  // Switched off, it still shows while a line has one (a bill opened again): it changes the total.
  const showDiscount = rows.some((r) => r.onDiscount && (columns.discount || !!r.line.discount?.value));
  if (isPhone)
    return (
      <div className="flex flex-col gap-2">
        {rows.map((row) => (
          <LineCard key={row.line.rowId} {...row} showDescription={columns.description} showDiscount={showDiscount} />
        ))}
        {picker}
      </div>
    );
  return <LinesTable rows={rows} columns={columns} showDiscount={showDiscount} picker={picker} priceTitle={priceTitle} />;
}

export const CELL = "px-2 py-1";
/** Long bills need rows in view: a little under the 40px every control has by default, still easy to tap. */
const COMPACT = "[&_button]:min-h-9 [&_input]:min-h-9 [&_select]:min-h-9";
/** Narrow windows keep the room for the item's name. */
export const EXTRA = "max-xl:hidden";

function LinesTable<L extends BillLine>({
  rows,
  columns,
  showDiscount,
  picker,
  priceTitle,
}: {
  rows: LineProps<L>[];
  columns: LineColumns;
  showDiscount: boolean;
  picker: React.ReactNode;
  priceTitle: string;
}) {
  const { t } = useTranslation(["common", "pos"]);
  const details = useItemDetails(columns.code || columns.category);
  const canPickUnit = useCanPickUnit();
  const detailOf = (line: L) => (line.custom ? undefined : details.get(line.itemId));
  const decimalsOf = useUnitDecimals();
  // Added up in thousandths: 0.1 + 0.2 kg must not show 0.30000000000000004.
  const totalQty = rows.reduce((n, r) => n + Math.round(r.line.displayQty * 1000), 0) / 1000;
  return (
    // No overflow-hidden: the picker's list opens over the edge.
    <div className="rounded-lg border border-neutral-200">
      <table className="w-full table-fixed text-body">
        <thead>
          <tr className="border-b border-neutral-200 bg-neutral-50 text-micro uppercase tracking-wide text-neutral-500 [&>th]:px-2 [&>th]:py-2 [&>th]:text-start [&>th]:font-semibold">
            <th scope="col" className="w-11 rounded-ss-lg">
              <span className="flex justify-center">#</span>
            </th>
            <th scope="col">{t("pos:cart.item")}</th>
            {columns.code && (
              <th scope="col" className={cn("w-36", EXTRA)}>
                {t("billLines.code")}
              </th>
            )}
            {columns.category && (
              <th scope="col" className={cn("w-32", EXTRA)}>
                {t("billLines.category")}
              </th>
            )}
            <th scope="col" className="w-32">
              {t("pos:cart.unit")}
            </th>
            <th scope="col" className="w-28">
              <span className="flex justify-end">{priceTitle}</span>
            </th>
            <th scope="col" className="w-32">
              <span className="flex justify-center">{t("pos:cart.qty")}</span>
            </th>
            {showDiscount && (
              <th scope="col" className="w-28">
                <span className="flex justify-end">{t("discount")}</span>
              </th>
            )}
            <th scope="col" className="w-32">
              <span className="flex justify-end">{t("total")}</span>
            </th>
            <th scope="col" className="w-12 rounded-se-lg">
              <ColumnsMenu columns={columns} />
            </th>
          </tr>
        </thead>
        <tbody className={cn("divide-y divide-neutral-100", COMPACT)}>
          {rows.map(
            (
              {
                line,
                price,
                amount,
                onQty,
                onPack,
                onUnit,
                onPrice,
                onDescription,
                onDiscount,
                onRemove,
                labels,
                priceLocked,
                costTip,
                below,
              },
              i,
            ) => {
              const factor = factorOf(line);
              const hasPacks = (line.packs?.length ?? 0) > 1;
              const detail = detailOf(line);
              return (
                <tr key={line.rowId} className="hover:bg-neutral-50/70">
                  <td className={cn(CELL, "text-center text-caption tabular-nums text-neutral-400")}>{i + 1}</td>
                  <td className={CELL}>
                    <span className="flex items-center gap-1.5">
                      <span className="line-clamp-2 break-words font-medium leading-5 text-neutral-900" title={line.name}>
                        {line.name}
                      </span>
                      {costTip && <span className="inline-flex shrink-0">{costTip}</span>}
                    </span>
                    <DescriptionInput line={line} on={columns.description} onChange={onDescription} />
                    {below && <div className="mt-1">{below}</div>}
                  </td>
                  {columns.code && (
                    <td className={cn(CELL, EXTRA, "truncate tabular-nums text-neutral-600")} title={detail?.code ?? undefined}>
                      {detail?.code ?? "—"}
                    </td>
                  )}
                  {columns.category && (
                    <td className={cn(CELL, EXTRA, "truncate text-neutral-600")} title={detail?.category ?? undefined}>
                      {detail?.category ?? "—"}
                    </td>
                  )}
                  <td className={cn(CELL, "truncate text-neutral-600")}>
                    {hasPacks ? (
                      <LinePackSwitch compact line={line} itemName={line.name} onChange={onPack} />
                    ) : canPickUnit(line) ? (
                      <LineUnitPicker line={line} onPicked={onUnit} className="h-9 px-2 text-caption" />
                    ) : (
                      (line.unitName ?? "—")
                    )}
                  </td>
                  <td className={cn(CELL, "text-end")}>
                    {priceLocked ? (
                      <span title={priceLocked} className="tabular-nums text-neutral-700">
                        {formatMoney(toPaisa(price * factor))}
                      </span>
                    ) : (
                      <LinePriceInput price={price} factor={factor} onPrice={onPrice} label={labels.price} />
                    )}
                  </td>
                  <td className={CELL}>
                    <QtyStepper
                      compact
                      decimals={decimalsOf(line.unitId)}
                      value={line.displayQty}
                      onChange={onQty}
                      labels={{
                        qty: labels.qty,
                        less: t("pos:cart.less", { name: line.name }),
                        more: t("pos:cart.more", { name: line.name }),
                      }}
                    />
                  </td>
                  {showDiscount && (
                    <td className={CELL}>
                      {onDiscount && (
                        <DiscountInput
                          value={line.discount}
                          label={t("billLines.discountFor", { name: line.name })}
                          onChange={onDiscount}
                        />
                      )}
                    </td>
                  )}
                  <td className={cn(CELL, "whitespace-nowrap text-end font-semibold tabular-nums text-neutral-900")}>
                    {formatMoney(amount)}
                  </td>
                  <td className={CELL}>
                    <button
                      type="button"
                      onClick={onRemove}
                      aria-label={labels.remove}
                      title={t("remove")}
                      className="mx-auto flex h-8 w-8 items-center justify-center rounded-lg text-neutral-400 hover:bg-danger-50 hover:text-danger-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            },
          )}
        </tbody>
      </table>
      <div className={cn("p-2", rows.length > 0 && "border-t border-neutral-200")}>{picker}</div>
      {rows.length > 0 && (
        <div className="flex items-center justify-end gap-6 rounded-b-lg border-t border-neutral-200 bg-neutral-50 px-4 py-2 text-caption text-neutral-600">
          <span className="me-auto">{t("billLines.items", { count: rows.length })}</span>
          <span className="tabular-nums">{t("billLines.totalQty", { qty: totalQty })}</span>
          <span className="font-semibold tabular-nums text-neutral-900">
            {formatMoney(rows.reduce((sum, r) => sum + r.amount, 0))}
          </span>
        </div>
      )}
    </div>
  );
}

/** The fields in the ⊕ menu and the shop setting behind each. */
const EXTRA_FIELDS = [
  { field: "code", setting: "billLineCode", label: "billLines.code" },
  { field: "category", setting: "billLineCategory", label: "billLines.category" },
  { field: "description", setting: "billLineDescription", label: "billLines.description" },
  { field: "discount", setting: "billLineDiscount", label: "discount" },
] as const;

/** The shop's extra fields (one setting for every till), and how the owner changes them. */
export function useLineColumns() {
  const queryClient = useQueryClient();
  const showError = useErrorToast();
  const canManage = useCan("settings.manage");
  const { data } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  const business = data?.business;
  const save = useMutation({
    mutationFn: (change: Partial<Record<(typeof EXTRA_FIELDS)[number]["setting"], boolean>>) =>
      window.api.updateBillSettings({ ...billSettingsOf(business!), ...change }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["onboarding-status"] }),
    onError: (e) => showError(e),
  });
  return {
    code: !!business?.billLineCode,
    category: !!business?.billLineCategory,
    description: !!business?.billLineDescription,
    discount: !!business?.billLineDiscount,
    change: canManage && business ? save.mutate : undefined,
    saving: save.isPending,
  };
}

type LineColumns = ReturnType<typeof useLineColumns>;

/** The ⊕ at the end of the titles: which extra fields this shop uses. Only for people who may change settings. */
function ColumnsMenu({ columns }: { columns: LineColumns }) {
  const { t } = useTranslation("common");
  const { change } = columns;
  if (!change) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t("billLines.columns")}
          title={t("billLines.columns")}
          className="mx-auto flex h-6 min-h-0 w-6 items-center justify-center rounded-full text-accent-600 hover:bg-accent-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
        >
          <CirclePlus className="h-4 w-4" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>{t("billLines.columns")}</DropdownMenuLabel>
        {EXTRA_FIELDS.map(({ field, setting, label }) => (
          <DropdownMenuCheckboxItem
            key={field}
            checked={columns[field]}
            disabled={columns.saving}
            onCheckedChange={(on) => change({ [setting]: on })}
          >
            {t(label)}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The line's note, under the item's name. Switched off, it still shows on a line that has one (a
 * bill opened again), so nothing prints that can't be seen here.
 */
function DescriptionInput({
  line,
  on,
  onChange,
  className,
}: {
  line: BillLine;
  on: boolean;
  onChange: (description: string) => void;
  className?: string;
}) {
  const { t } = useTranslation("common");
  if (!on && line.description === undefined) return null;
  return (
    <input
      type="text"
      value={line.description ?? ""}
      onChange={(e) => onChange(e.target.value)}
      maxLength={LINE_DESCRIPTION_MAX}
      dir="auto"
      placeholder={t("billLines.addDescription")}
      aria-label={t("billLines.descriptionFor", { name: line.name })}
      className={cn(
        "-ms-1 block h-6 !min-h-0 w-full rounded border border-transparent bg-transparent px-1 text-caption text-neutral-600 placeholder:text-neutral-400 hover:border-neutral-200 focus:border-neutral-300 focus:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500",
        className,
      )}
    />
  );
}

/** Whether a line's unit can be picked or changed here. One with packs switches between them instead. */
function useCanPickUnit() {
  const canManage = useCan("items.manage");
  return (line: BillLine) => canManage && !line.custom && !line.packs?.length;
}

/** Each item's code and category name, read only while a column needs them. */
export function useItemDetails(enabled: boolean) {
  const { data: items } = useQuery({ queryKey: ["items"], queryFn: () => window.api.listItems(), enabled });
  const { data: categories } = useItemList("categories", enabled);
  return React.useMemo(() => {
    const names = new Map(categories?.map((c) => [c.id, c.name]));
    return new Map(
      items?.map((i) => [i.id, { code: i.sku || null, category: (i.categoryId && names.get(i.categoryId)) || null }]),
    );
  }, [items, categories]);
}

/** Phones: the name and amount on top, − quantity + and the price under it, the pack switch on its own line. */
function LineCard<L extends BillLine>({
  line,
  price,
  amount,
  onQty,
  onPack,
  onUnit,
  onPrice,
  onDescription,
  onRemove,
  labels,
  priceLocked,
  costTip,
  below,
  showDescription,
  onDiscount,
  showDiscount,
}: LineProps<L> & { showDescription: boolean; showDiscount: boolean }) {
  const { t } = useTranslation(["pos", "common"]);
  const { name } = line;
  const canPickUnit = useCanPickUnit();
  const decimalsOf = useUnitDecimals();
  const factor = factorOf(line);
  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-neutral-200 bg-white p-3">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 pt-1 text-body font-medium text-neutral-900">
          {name}
          {costTip && <span className="ms-1.5 inline-flex align-middle">{costTip}</span>}
        </p>
        <p className="pt-1 text-body font-semibold tabular-nums text-neutral-900">{formatMoney(amount)}</p>
        <Button variant="ghost" size="icon" aria-label={labels.remove} onClick={onRemove} className="-me-1.5 -mt-0.5">
          <Trash2 className="h-4 w-4 text-danger-500" aria-hidden="true" />
        </Button>
      </div>
      <div className="flex items-center gap-2">
        <QtyStepper
          decimals={decimalsOf(line.unitId)}
          value={line.displayQty}
          onChange={onQty}
          labels={{ qty: labels.qty, less: t("cart.less", { name }), more: t("cart.more", { name }) }}
          className="rounded-xl"
        />
        <span className="text-neutral-400" aria-hidden="true">
          ×
        </span>
        <label className="flex h-11 min-w-0 flex-1 items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 focus-within:ring-2 focus-within:ring-accent-500">
          <span className="text-caption text-neutral-500">Rs</span>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            value={Math.round(price * factor * 100) / 100}
            onChange={(e) => onPrice((Number(e.target.value) || 0) / factor)}
            onFocus={(e) => e.currentTarget.select()}
            readOnly={!!priceLocked}
            title={priceLocked}
            aria-label={labels.price}
            className="h-full min-w-0 flex-1 bg-transparent text-[16px] tabular-nums focus:outline-none"
          />
        </label>
      </div>
      <div className="flex empty:hidden">
        <LinePackSwitch line={line} itemName={name} onChange={onPack} />
      </div>
      {canPickUnit(line) && <LineUnitPicker line={line} onPicked={onUnit} className="max-md:h-11" />}
      {showDiscount && onDiscount && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-body text-neutral-600">{t("common:discount")}</span>
          <DiscountInput
            value={line.discount}
            label={t("common:billLines.discountFor", { name })}
            onChange={onDiscount}
            className="h-11 w-40 rounded-xl text-[16px]"
          />
        </div>
      )}
      <DescriptionInput
        line={line}
        on={showDescription}
        onChange={onDescription}
        className="ms-0 h-11 rounded-xl border-neutral-300 px-3 text-[16px]"
      />
      {below}
    </div>
  );
}
