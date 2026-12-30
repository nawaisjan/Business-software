import * as React from "react";
import { useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Plus, Search } from "lucide-react";
import { Button, Input, Skeleton, cn, useDebouncedValue, useIsPhone, useToast } from "@business-suite/ui";
import { formatMoney, toRupees } from "@business-suite/types";
import type { ItemPack } from "@business-suite/core";
import { QueryErrorState, QueryView } from "./QueryStates";
import { useItemList } from "../lib/item-lists";
import { linePacksOf, useItemPacks, type LinePack } from "../lib/line-packs";
import { ServiceTag } from "./ServiceTag";
import { CameraScanButton } from "./CameraScanner";
import { PhoneScanButton } from "./PhoneScanner";
import { ItemThumb } from "./ItemThumb";
import { PickerNote, PickerRow, PickerSheet } from "./PickerSheet";
import { ItemFormula } from "./ItemFormula";

export interface PickedItem {
  id: string;
  name: string;
  sku: string | null;
  salePrice: number; // rupees
  purchasePrice: number; // rupees
  unitId: string | null;
  unitName: string | null;
  /** Its own unit then its packs (empty without packs). */
  packs: LinePack[];
  /** Sales tax type; null = the shop's default. */
  taxTypeId: string | null;
  /** Its stock is kept per batch and expiry (when the shop tracks them). */
  hasBatch: boolean;
  /** Paisa per base unit for the owner's profit line: average cost, else purchase price; null when unknown or hidden (cashiers). */
  cost: number | null;
  /** The pack whose barcode was scanned (a carton scan adds a carton); unset = the base unit. */
  packingId?: string | null;
}

/** An item row (paisa prices) as the picker hands it to a bill (rupees, unit names resolved). */
export function toPickedItem(
  item: {
    id: string;
    name: string;
    sku: string | null;
    salePrice: number;
    purchasePrice: number | null;
    averageCost?: number | null;
    unitId: string | null;
    taxTypeId?: string | null;
    hasBatch?: boolean;
  },
  units: { id: string; name: string }[],
  packs: ItemPack[],
): PickedItem {
  const unitName = units.find((u) => u.id === item.unitId)?.name ?? null;
  return {
    id: item.id,
    name: item.name,
    sku: item.sku,
    salePrice: toRupees(item.salePrice),
    purchasePrice: toRupees(item.purchasePrice ?? 0),
    unitId: item.unitId,
    unitName,
    packs: linePacksOf(item.id, unitName, packs),
    taxTypeId: item.taxTypeId ?? null,
    hasBatch: item.hasBatch ?? false,
    cost: item.averageCost ?? item.purchasePrice ?? null,
  };
}

/** Shared by New Sale and Purchases — search-to-add, never a pre-filled empty row. */
export function ItemPicker({
  onSelect,
  placeholder,
  goodsOnly,
  sellHere,
  phone,
  price,
}: {
  onSelect: (item: PickedItem) => void;
  placeholder?: string;
  /** Leave services out (purchases, stock in/out: a service has no stock). */
  goodsOnly?: boolean;
  /** Selling: only this branch's items, at its prices, with its stock. */
  sellHere?: boolean;
  /** Offer a phone as a wireless scanner (receiving stock away from the counter). */
  phone?: boolean;
  /** Phones: the price shown on each row (a bill's own price). */
  price?: "sale" | "purchase";
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { t } = useTranslation("items");
  const effectivePlaceholder = placeholder ?? t("picker.placeholder");
  const [search, setSearch] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const searchTerm = useDebouncedValue(search).trim();
  // Phones: a screen of its own that stays open while items are added, counting each one.
  const isPhone = useIsPhone();
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [added, setAdded] = React.useState<Record<string, number>>({});
  const addedCount = Object.values(added).reduce((n, c) => n + c, 0);

  const searchQuery = (term: string) => ({
    queryKey: ["items", "picker", sellHere ? "here" : "all", term],
    queryFn: () => window.api.listItems(term || undefined, { sellHere }),
  });
  const resultsQuery = useQuery({
    ...searchQuery(searchTerm),
    enabled: isPhone ? sheetOpen : open,
    // Keep the last results on screen while the next search loads (no flicker per keystroke).
    placeholderData: keepPreviousData,
  });
  const usable = (items: NonNullable<typeof resultsQuery.data>) => items.filter((item) => !goodsOnly || !item.isService);
  const results = usable(resultsQuery.data ?? []);

  // The row Enter adds; the arrow keys move it. None until something is typed, so a stray Enter adds nothing.
  const [active, setActive] = React.useState(-1);
  const listId = React.useId();
  const listShown = open && results.length > 0;
  const entering = React.useRef<string | null>(null);

  function moveTo(index: number) {
    setActive(index);
    document.getElementById(`${listId}-${index}`)?.scrollIntoView({ block: "nearest" });
  }

  // Loaded up front: a scan picks an item without the list ever opening.
  const { data: units = [] } = useItemList("units");
  const packs = useItemPacks();

  function pick(item: Parameters<typeof toPickedItem>[0], packingId: string | null = null) {
    onSelect({ ...toPickedItem(item, units, packs), packingId });
    setAdded((prev) => ({ ...prev, [item.id]: (prev[item.id] ?? 0) + 1 }));
    // The phone's list stays as it is, for the next item.
    if (isPhone) return;
    setSearch("");
    setActive(-1);
    setOpen(false);
  }

  /**
   * The item with exactly this code (camera, or a scanner gun typing into the box). false = no item has it;
   * a sentence = why it can't go on this bill.
   */
  async function pickByCode(code: string): Promise<boolean | string> {
    const found = await window.api.findItemByCode(code.trim());
    if (!found) return false;
    if (sellHere && found.soldHere === false) return t("pos:notSoldHere", { name: found.item.name });
    if (goodsOnly && found.item.isService) return t("picker.serviceHere", { name: found.item.name });
    pick(found.item, found.pack?.id ?? null);
    return true;
  }

  /** A phone's scan: nothing is on screen at the phone's end, so problems show here. */
  async function phoneScan(code: string) {
    try {
      const outcome = await pickByCode(code);
      if (outcome === false) toast.error(t("common:camera.notFound", { code }));
      else if (typeof outcome === "string") toast.error(outcome);
    } catch {
      toast.error(t("common:camera.lookupFailed", { code }));
    }
  }

  /**
   * Enter: the row moved to with the arrows, else the item with exactly this code (a scanner gun ends with
   * Enter), else the first match. Matches are asked for again, as the list may still show the last search.
   */
  async function enter() {
    const term = search.trim();
    if (active > 0 || (!term && active === 0)) {
      if (term === searchTerm && results[active]) pick(results[active]);
      return;
    }
    // A second Enter while the first is still looking must not add the item twice.
    if (!term || entering.current === term) return;
    entering.current = term;
    try {
      const outcome = await pickByCode(term);
      if (typeof outcome === "string") toast.error(outcome);
      if (outcome !== false) return;
      const [first] = usable(await queryClient.fetchQuery(searchQuery(term)));
      if (first) pick(first);
    } catch {
      toast.error(t("common:camera.lookupFailed", { code: term }));
    } finally {
      entering.current = null;
    }
  }

  if (isPhone) {
    const rowPrice = (item: (typeof results)[number]) =>
      // Cashiers get no purchase prices: none is shown.
      price === "sale" ? item.salePrice : price === "purchase" ? item.purchasePrice : null;
    return (
      <>
        <div className="flex gap-2">
          <Button
            variant="outline"
            className="h-12 flex-1 rounded-xl border-dashed border-accent-300 text-body font-semibold text-accent-700 hover:bg-accent-50"
            onClick={() => {
              setSearch("");
              setAdded({});
              setSheetOpen(true);
            }}
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
            {t("picker.addItems")}
          </Button>
          <CameraScanButton onCode={pickByCode} className="h-12 w-12 rounded-xl" />
        </div>
        <PickerSheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          title={t("picker.addItems")}
          search={search}
          onSearch={setSearch}
          placeholder={effectivePlaceholder}
          searchEnd={<CameraScanButton onCode={pickByCode} continuous className="h-12 w-12 rounded-xl" />}
          footer={
            <Button onClick={() => setSheetOpen(false)}>
              {addedCount ? t("picker.doneAdded", { count: addedCount }) : t("common:done")}
            </Button>
          }
        >
          {resultsQuery.data === undefined && resultsQuery.isPending && <PickerNote>{t("common:loading")}</PickerNote>}
          {resultsQuery.data === undefined && resultsQuery.isError && (
            <li>
              <QueryErrorState query={resultsQuery} compact />
            </li>
          )}
          {resultsQuery.data && results.length === 0 && (
            <PickerNote>{searchTerm ? t("picker.noResults", { search: searchTerm }) : t("picker.none")}</PickerNote>
          )}
          {results.map((item) => {
            const amount = rowPrice(item);
            const count = added[item.id];
            return (
              <PickerRow
                key={item.id}
                start={<ItemThumb item={item} className="h-11 w-11 rounded-lg text-caption" />}
                title={item.name}
                sub={
                  <>
                    <ItemFormula formula={item.formula} className="block" />
                    {amount != null && <span className="font-medium text-neutral-700">{formatMoney(amount)}</span>}
                    {amount != null && " · "}
                    {item.isService ? <ServiceTag /> : t("picker.stock", { count: item.currentStock })}
                  </>
                }
                selected={!!count}
                end={
                  count ? (
                    <span className="flex h-8 min-w-8 shrink-0 items-center justify-center rounded-full bg-accent-600 px-2 text-caption font-semibold tabular-nums text-white">
                      {count}
                    </span>
                  ) : (
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-accent-300 text-accent-700">
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </span>
                  )
                }
                onClick={() => pick(item)}
              />
            );
          })}
        </PickerSheet>
      </>
    );
  }

  return (
    <div className="relative">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute start-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-neutral-400"
            aria-hidden="true"
          />
          <Input
            placeholder={effectivePlaceholder}
            className="ps-9 max-md:ps-10"
            value={search}
            role="combobox"
            aria-expanded={listShown}
            aria-controls={listShown ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={listShown && active >= 0 ? `${listId}-${active}` : undefined}
            autoComplete="off"
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setSearch(e.target.value);
              setActive(e.target.value.trim() ? 0 : -1);
              setOpen(true);
            }}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" && listShown) moveTo(Math.min(active + 1, results.length - 1));
              else if (e.key === "ArrowUp" && listShown) moveTo(Math.max(active - 1, 0));
              else if (e.key === "Enter" && (search.trim() || active >= 0)) void enter();
              else return;
              e.preventDefault();
            }}
          />
        </div>
        <CameraScanButton onCode={pickByCode} />
        {phone && <PhoneScanButton onCode={phoneScan} />}
      </div>
      {open && results.length === 0 && (resultsQuery.data === undefined || searchTerm !== "") && (
        // mousedown is prevented so clicking Retry doesn't blur the input and close the list.
        <div
          className="absolute z-10 mt-1 w-full rounded border border-neutral-200 bg-white p-2 shadow-lg"
          onMouseDown={(e) => e.preventDefault()}
        >
          <QueryView
            query={resultsQuery}
            compact
            loading={
              <div className="flex flex-col gap-2 p-1">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex items-center justify-between gap-4">
                    <Skeleton className="h-4 w-1/2" />
                    <Skeleton className="h-3 w-16" />
                  </div>
                ))}
              </div>
            }
          >
            {() => <p className="px-1 py-1.5 text-body text-neutral-500">{t("picker.noResults", { search: searchTerm })}</p>}
          </QueryView>
        </div>
      )}
      {listShown && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded border border-neutral-200 bg-white shadow-lg"
        >
          {results.map((item, i) => (
            <li
              key={item.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={cn(
                "flex cursor-pointer items-center justify-between px-3 py-2 text-body",
                i === active ? "bg-accent-50" : "hover:bg-neutral-50",
              )}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(item)}
            >
              <span className="flex min-w-0 flex-col">
                <span>{item.name}</span>
                <ItemFormula formula={item.formula} />
              </span>
              {item.isService ? (
                <ServiceTag />
              ) : (
                <span className="text-caption text-neutral-500">{t("picker.stock", { count: item.currentStock })}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
