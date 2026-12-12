import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import { Button, Input, useIsPhone } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { LinePackSwitch, factorOf, type PackedLine } from "../lib/line-packs";
import { QtyStepper } from "./QtyStepper";

/**
 * One line of a bill being entered (Sale, Purchase): name, quantity, pack, price, amount, remove.
 * One row on wider screens. Phones (plans/research/mobile-web.md): a card, the name and amount on
 * top, − quantity + and the price under it, the pack switch on a line of its own when the item has packs.
 * The price box shows the price of one of the line's pack (a carton's price on a carton line);
 * `price` is kept per base unit.
 */
export function BillLineRow({
  line,
  name,
  price,
  amount,
  onQty,
  onPack,
  onPrice,
  onRemove,
  labels,
  priceLocked,
  costTip,
}: {
  line: PackedLine;
  name: string;
  price: number;
  /** The line's total in paisa. */
  amount: number;
  onQty: (displayQty: number) => void;
  onPack: (packingId: string | null) => void;
  onPrice: (price: number) => void;
  onRemove: () => void;
  labels: { qty: string; price: string; remove: string };
  /** Why the price can't be changed (a cashier without the discount permission). */
  priceLocked?: string;
  /** The ⓘ cost tip shown beside the name (Sale only, when switched on). */
  costTip?: React.ReactNode;
}) {
  const { t } = useTranslation("pos");
  const isPhone = useIsPhone();
  const factor = factorOf(line);
  const unitPrice = Math.round(price * factor * 100) / 100;
  const changePrice = (typed: string) => onPrice((Number(typed) || 0) / factor);
  const remove = (
    <Button variant="ghost" size="icon" aria-label={labels.remove} onClick={onRemove}>
      <Trash2 className="h-4 w-4 text-danger-500" aria-hidden="true" />
    </Button>
  );
  if (isPhone) {
    return (
      <div className="flex flex-col gap-2.5 rounded-xl border border-neutral-200 bg-white p-3">
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1 pt-1 text-body font-medium text-neutral-900">
            {name}
            {costTip && <span className="ms-1.5 inline-flex align-middle">{costTip}</span>}
          </p>
          <p className="pt-1 text-body font-semibold tabular-nums text-neutral-900">{formatMoney(amount)}</p>
          <span className="-me-1.5 -mt-0.5">{remove}</span>
        </div>
        <div className="flex items-center gap-2">
          <QtyStepper
            decimals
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
              value={unitPrice}
              onChange={(e) => changePrice(e.target.value)}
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
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3 rounded border border-neutral-200 p-3">
      <span className="flex flex-1 items-center gap-1.5 text-body text-neutral-900">
        {name}
        {costTip}
      </span>
      <Input
        type="number"
        inputMode="numeric"
        min={1}
        value={line.displayQty}
        onChange={(e) => onQty(Number(e.target.value) || 1)}
        className="w-20"
        aria-label={labels.qty}
      />
      <LinePackSwitch line={line} itemName={name} onChange={onPack} />
      <Input
        type="number"
        inputMode="decimal"
        min={0}
        step="0.01"
        value={unitPrice}
        onChange={(e) => changePrice(e.target.value)}
        readOnly={!!priceLocked}
        title={priceLocked}
        className="w-28"
        aria-label={labels.price}
      />
      <span className="w-28 text-end text-body font-medium text-neutral-900">{formatMoney(amount)}</span>
      {remove}
    </div>
  );
}
