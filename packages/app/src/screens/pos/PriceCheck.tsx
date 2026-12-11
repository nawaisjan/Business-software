import * as React from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Plus, SearchX } from "lucide-react";
import { Button, EmptyState, Input, Modal, SkeletonList, useDebouncedValue } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { ItemWithStock } from "@business-suite/core";
import { ItemThumb } from "../../components/ItemThumb";
import { QueryView } from "../../components/QueryStates";
import { StockBadge } from "./ProductBrowser";
import { CameraScanButton } from "../../components/CameraScanner";

/** How many matches a price check lists (a scan or a few letters narrows it fast). */
const MATCHES = 8;

/**
 * Price check (Toast's price lookup): scan or type to see an item's price and stock here and at
 * other branches, without touching the bill. "Add" puts it on the bill when the customer wants it.
 */
export function PriceCheck({
  open,
  onOpenChange,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (item: ItemWithStock) => void;
}) {
  const { t } = useTranslation("pos");
  const [search, setSearch] = React.useState("");
  const term = useDebouncedValue(search.trim());
  React.useEffect(() => {
    if (open) setSearch("");
  }, [open]);

  /** A camera scan shows that item: by its own code, or by a pack's barcode (which the search doesn't cover). */
  async function showCode(code: string): Promise<boolean> {
    const found = await window.api.findItemByCode(code);
    if (found) setSearch(found.item.sku ?? found.item.name);
    return !!found;
  }

  // The same cache as the register's search.
  const query = useQuery({
    queryKey: ["items", "here", term],
    queryFn: () => window.api.listItems(term, { sellHere: true }),
    enabled: open && term.length > 0,
    placeholderData: keepPreviousData,
  });

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t("priceCheck.title")} description={t("priceCheck.hint")}>
      <div className="flex flex-col gap-4">
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <Input
              data-autofocus
              aria-label={t("priceCheck.search")}
              placeholder={t("priceCheck.search")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <CameraScanButton onCode={showCode} />
        </div>
        {term && (
          <QueryView query={query} loading={<SkeletonList rows={3} />}>
            {(items) =>
              items.length === 0 ? (
                <EmptyState
                  compact
                  icon={SearchX}
                  title={t("noMatch", { search: term })}
                  description={t("priceCheck.noMatchHint")}
                />
              ) : (
                <ul className="flex flex-col divide-y divide-neutral-100 rounded-lg border border-neutral-200" role="list">
                  {items.slice(0, MATCHES).map((item) => (
                    <li key={item.id} className="flex items-center gap-3 px-3 py-2.5">
                      <ItemThumb item={item} className="h-10 w-10 rounded-md text-caption" />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-body font-medium text-neutral-900">{item.name}</span>
                        {item.sku && <span className="truncate font-mono text-micro text-neutral-500">{item.sku}</span>}
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <span className="whitespace-nowrap text-headline tabular-nums text-neutral-900">
                          {formatMoney(item.salePrice)}
                        </span>
                        <StockBadge item={item} />
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-10 w-10 shrink-0 px-0"
                        aria-label={t("priceCheck.add", { name: item.name })}
                        title={t("priceCheck.add", { name: item.name })}
                        onClick={() => {
                          onAdd(item);
                          onOpenChange(false);
                        }}
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )
            }
          </QueryView>
        )}
      </div>
    </Modal>
  );
}
