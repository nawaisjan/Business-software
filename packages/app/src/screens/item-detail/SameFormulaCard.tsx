import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Card, CardTitle, cn } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { sameFormula } from "@business-suite/core/client";
import type { ItemWithStock } from "@business-suite/core";
import { useFeature } from "../../lib/features";

/**
 * Other brands of the same medicine (plans/research/shop-types.md, 1b): same salts and strengths, then the
 * same salts in other strengths. In stock first, then cheapest. Uses the item list the page already loaded.
 */
export function SameFormulaCard({ item }: { item: ItemWithStock }) {
  const { t } = useTranslation("items");
  const on = useFeature("trackFormula");
  const { data: items = [] } = useQuery({ queryKey: ["items"], queryFn: () => window.api.listItems(), enabled: on });
  if (!on || !item.formula) return null;
  const { same, otherStrengths } = sameFormula(item, items);

  return (
    <Card>
      <CardTitle>{t("formula.sameTitle")}</CardTitle>
      <p className="mt-1 text-caption text-neutral-500">{item.formula}</p>
      {same.length === 0 && otherStrengths.length === 0 ? (
        <p className="mt-3 text-body text-neutral-500">{t("formula.noSame")}</p>
      ) : (
        <div className="mt-2 flex flex-col gap-3">
          <Brands items={same} />
          {otherStrengths.length > 0 && (
            <div className="flex flex-col gap-1">
              <h4 className="text-caption font-medium text-neutral-600">{t("formula.otherStrengths")}</h4>
              <Brands items={otherStrengths} showFormula />
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function Brands({ items, showFormula }: { items: ItemWithStock[]; showFormula?: boolean }) {
  const { t } = useTranslation("items");
  if (!items.length) return null;
  return (
    <ul className="flex flex-col divide-y divide-neutral-100">
      {items.map((other) => {
        const sellable = other.currentStock - other.cantSell;
        return (
          <li key={other.id}>
            <Link
              to={`/items/${other.id}`}
              className="flex items-center justify-between gap-3 rounded-md py-2 hover:bg-neutral-50"
            >
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-body font-medium text-neutral-900">{other.name}</span>
                {showFormula && <span className="truncate text-micro text-neutral-500">{other.formula}</span>}
              </span>
              <span className="flex shrink-0 flex-col items-end">
                <span className="text-body font-semibold tabular-nums text-neutral-900">{formatMoney(other.salePrice)}</span>
                <span className={cn("text-micro tabular-nums", sellable > 0 ? "text-success-700" : "text-neutral-400")}>
                  {sellable > 0 ? t("formula.inStock", { count: sellable }) : t("formula.outOfStock")}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
