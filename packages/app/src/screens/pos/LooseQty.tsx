import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button, Input, Modal } from "@business-suite/ui";
import { fitsDecimals, roundQty } from "@business-suite/core/client";
import { formatMoney, toPaisa } from "@business-suite/types";

/** An item sold loose (its unit takes parts, like Kg): what the register asks before adding it. */
export interface LooseItem {
  name: string;
  /** Rupees per unit. */
  price: number;
  unitName: string;
  decimals: number;
}

/** Quick amounts: quarters for weight and volume (3 decimals), halves for length (Meter, Gaz). */
const QUICK = { fine: [0.25, 0.5, 0.75, 1, 2, 5], half: [0.5, 1, 1.5, 2, 2.5, 3] };
const FRACTIONS: Record<string, string> = { "0.25": "¼", "0.5": "½", "0.75": "¾", "1.5": "1½", "2.5": "2½" };

/**
 * "How much?" for a loose item (plans/research/selling-in-parts.md, 2c): a quick button adds at once,
 * or type any amount (1.250 Kg) and see the line's total before adding.
 */
export function LooseQty({
  item,
  onOpenChange,
  onAdd,
}: {
  item: LooseItem | null;
  onOpenChange: (open: boolean) => void;
  onAdd: (qty: number) => void;
}) {
  const { t } = useTranslation(["pos", "common"]);
  const [typed, setTyped] = React.useState("");
  const [tried, setTried] = React.useState(false);
  // Kept while closing, so the box doesn't empty out during its fade.
  const [shown, setShown] = React.useState(item);
  React.useEffect(() => {
    if (!item) return;
    setShown(item);
    setTyped("");
    setTried(false);
  }, [item]);
  if (!shown) return null;

  const qty = Number(typed);
  const error = !tried
    ? undefined
    : !(qty > 0)
      ? t("pos:loose.missing")
      : !fitsDecimals(qty, shown.decimals)
        ? t("pos:loose.tooFine", { count: shown.decimals })
        : undefined;
  const add = (amount: number) => {
    onAdd(roundQty(amount));
    onOpenChange(false);
  };
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (qty > 0 && fitsDecimals(qty, shown!.decimals)) add(qty);
  }
  const quick = shown.decimals >= 3 ? QUICK.fine : QUICK.half;

  return (
    <Modal
      open={!!item}
      onOpenChange={onOpenChange}
      title={shown.name}
      description={t("pos:loose.price", { price: formatMoney(toPaisa(shown.price)), unit: shown.unitName })}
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
        <div className="grid grid-cols-3 gap-2" role="group" aria-label={t("pos:loose.quick")}>
          {quick.map((q) => (
            <Button
              key={q}
              type="button"
              variant="outline"
              className="h-12 text-body font-semibold tabular-nums"
              onClick={() => add(q)}
            >
              {FRACTIONS[String(q)] ?? q} {shown.unitName}
            </Button>
          ))}
        </div>
        <Input
          data-autofocus
          label={t("pos:loose.howMuch", { unit: shown.unitName })}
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
          {qty > 0
            ? t("pos:loose.total", {
                qty: roundQty(qty),
                unit: shown.unitName,
                price: formatMoney(toPaisa(shown.price)),
                total: formatMoney(toPaisa(qty * shown.price)),
              })
            : t("pos:loose.hint")}
        </p>
      </form>
    </Modal>
  );
}
