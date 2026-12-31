import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button, Input, Modal } from "@business-suite/ui";
import { fitsDecimals, qtyForAmount, roundQty } from "@business-suite/core/client";
import { formatMoney, toPaisa, toRupees } from "@business-suite/types";

/** An item sold loose (its unit takes parts, like Kg): what the register asks before adding it. */
export interface LooseItem {
  name: string;
  /** Rupees per unit. */
  price: number;
  unitName: string;
  decimals: number;
}

/** What goes on the bill: `unitPrice` (rupees) only when sold by rupees, the line's own price for that amount. */
export interface LooseLine {
  qty: number;
  unitPrice?: number;
}

/** Quick amounts: quarters for weight and volume (3 decimals), halves for length (Meter, Gaz), rupees. */
const QUICK = { fine: [0.25, 0.5, 0.75, 1, 2, 5], half: [0.5, 1, 1.5, 2, 2.5, 3], rupees: [50, 100, 200, 300, 500, 1000] };
const FRACTIONS: Record<string, string> = { "0.25": "¼", "0.5": "½", "0.75": "¾", "1.5": "1½", "2.5": "2½" };

/**
 * "How much?" for a loose item (plans/research/selling-in-parts.md, 2c): a quick button adds at once,
 * or type any amount (1.250 Kg) and see the line's total before adding. "By rupees" (2d) sells money's worth
 * ("Rs 100 ki cheeni"): the line gets the weight to hand over and a price that makes it that amount.
 */
export function LooseQty({
  item,
  onOpenChange,
  onAdd,
}: {
  item: LooseItem | null;
  onOpenChange: (open: boolean) => void;
  onAdd: (line: LooseLine) => void;
}) {
  const { t } = useTranslation(["pos", "common"]);
  const [typed, setTyped] = React.useState("");
  const [tried, setTried] = React.useState(false);
  const [byRupees, setByRupees] = React.useState(false);
  // Kept while closing, so the box doesn't empty out during its fade.
  const [shown, setShown] = React.useState(item);
  React.useEffect(() => {
    if (!item) return;
    setShown(item);
    setTyped("");
    setTried(false);
    setByRupees(false);
  }, [item]);
  if (!shown) return null;

  const price = toPaisa(shown.price);
  /** What a typed or tapped number puts on the bill; null = not a quantity this unit takes. */
  const lineFor = (n: number): LooseLine | null => {
    if (!byRupees) return n > 0 && fitsDecimals(n, shown.decimals) ? { qty: roundQty(n) } : null;
    const r = qtyForAmount(toPaisa(n), price, shown.decimals);
    return r && { qty: r.qty, unitPrice: toRupees(r.unitPrice) };
  };
  const typedNumber = Number(typed);
  const line = lineFor(typedNumber);
  const error = !tried
    ? undefined
    : !(typedNumber > 0)
      ? t(byRupees ? "pos:loose.missingRupees" : "pos:loose.missing")
      : line
        ? undefined
        : byRupees
          ? t("pos:loose.tooLittle")
          : t("pos:loose.tooFine", { count: shown.decimals });
  const add = (picked: LooseLine | null) => {
    if (!picked) return;
    onAdd(picked);
    onOpenChange(false);
  };
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    add(line);
  }
  function pickMode(rupees: boolean) {
    setByRupees(rupees);
    setTyped("");
    setTried(false);
  }
  const quick = byRupees ? QUICK.rupees : shown.decimals >= 3 ? QUICK.fine : QUICK.half;

  return (
    <Modal
      open={!!item}
      onOpenChange={onOpenChange}
      title={shown.name}
      description={t("pos:loose.price", { price: formatMoney(price), unit: shown.unitName })}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common:cancel")}
          </Button>
          <Button type="submit" form="pos-loose-qty">
            {t("pos:loose.add")}
          </Button>
        </>
      }
    >
      <form id="pos-loose-qty" className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <div className="flex gap-2" role="group" aria-label={t("pos:loose.sellBy")}>
          {[false, true].map((rupees) => (
            <Button
              key={String(rupees)}
              type="button"
              size="sm"
              variant={byRupees === rupees ? "primary" : "outline"}
              aria-pressed={byRupees === rupees}
              onClick={() => pickMode(rupees)}
              className="flex-1"
            >
              {rupees ? t("pos:loose.byRupees") : t("pos:loose.byQty", { unit: shown.unitName })}
            </Button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label={t("pos:loose.quick")}>
          {quick.map((q) => {
            const picked = lineFor(q);
            return (
              <Button
                key={q}
                type="button"
                variant="outline"
                className="h-12 text-body font-semibold tabular-nums"
                disabled={!picked}
                onClick={() => add(picked)}
              >
                {byRupees ? formatMoney(toPaisa(q), { whole: true }) : `${FRACTIONS[String(q)] ?? q} ${shown.unitName}`}
              </Button>
            );
          })}
        </div>
        <Input
          key={String(byRupees)}
          data-autofocus
          label={byRupees ? t("pos:loose.howMuchRupees") : t("pos:loose.howMuch", { unit: shown.unitName })}
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          placeholder="0"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onWheel={(e) => e.currentTarget.blur()}
          error={error}
        />
        <p className="text-body tabular-nums text-neutral-600" aria-live="polite">
          {line && line.unitPrice != null
            ? t("pos:loose.weigh", {
                qty: line.qty,
                unit: shown.unitName,
                total: formatMoney(Math.round(line.qty * toPaisa(line.unitPrice))),
              })
            : line
              ? t("pos:loose.total", {
                  qty: line.qty,
                  unit: shown.unitName,
                  price: formatMoney(price),
                  total: formatMoney(Math.round(line.qty * price)),
                })
              : t(byRupees ? "pos:loose.hintRupees" : "pos:loose.hint")}
        </p>
      </form>
    </Modal>
  );
}
