import * as React from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { LayoutGrid, List, Package, PackagePlus, Plus, SearchX, Star } from "lucide-react";
import { Button, EmptyState, ErrorState, Skeleton, cn } from "@business-suite/ui";
import { formatMoney, now } from "@business-suite/types";
import { stockStatus } from "@business-suite/core/client";
import type { ItemWithStock } from "@business-suite/core";
import { ItemThumb } from "../../components/ItemThumb";
import { useCan } from "../../lib/use-can";
import { useErrorToast } from "../../lib/use-error-toast";
import { ipcErrorMessage } from "../../lib/errors";
import { useSeen } from "../../lib/use-seen";
import { usePosPrefs } from "./pos-prefs";
import { ServiceTag } from "../../components/ServiceTag";
import { ChoiceFilter } from "../../components/ListToolbar";
import { useItemList } from "../../lib/item-lists";
import { ItemFormula } from "../../components/ItemFormula";

/** Cards rendered at first and added each time the end of the list comes into view. */
const PAGE = 60;
/** Favourites before the shop pins its own: best sellers of the last 30 days. */
const BEST_SELLERS = { days: 30, count: 24 };

export interface ProductBrowserHandle {
  /** Moves the keyboard focus to the first product (from the search box). */
  focusFirst: () => boolean;
}

/** The left side of the register: tabs, the grid or list of products, and their states. */
export const ProductBrowser = React.forwardRef<
  ProductBrowserHandle,
  {
    /** What's typed in the search box (debounced); empty = browse by tab. */
    search: string;
    onAdd: (item: ItemWithStock) => void;
    /** Opens Add item, with the name or code to fill in. */
    onAddNew?: (defaults: { name?: string }) => void;
    /** Sells what was searched for as a custom line (staff who may set prices). */
    onCustom?: (name: string) => void;
  }
>(function ProductBrowser({ search, onAdd, onAddNew, onCustom }, ref) {
  const { t } = useTranslation(["pos", "common"]);
  const view = usePosPrefs((s) => s.view);
  const setView = usePosPrefs((s) => s.setView);
  const canPin = useCan("items.manage");
  const gridRef = React.useRef<HTMLDivElement>(null);
  const term = search.trim();

  const all = useSellHereItems();
  const searched = useQuery({
    queryKey: ["items", "here", term],
    queryFn: () => window.api.listItems(term, { sellHere: true }),
    enabled: term.length > 0,
    placeholderData: keepPreviousData,
  });
  const { data: categories = [] } = useQuery({ queryKey: ["categories"], queryFn: () => window.api.listCategories() });
  const { data: bestIds = [] } = useQuery({
    queryKey: ["items", "top-selling"],
    queryFn: () => window.api.listTopSellingItemIds(now() - BEST_SELLERS.days * 86_400_000, BEST_SELLERS.count),
    staleTime: 5 * 60_000,
  });

  const items = all.data ?? [];
  const pinned = items.filter((i) => i.posFavourite);
  const byId = new Map(items.map((i) => [i.id, i]));
  const favourites = pinned.length ? pinned : bestIds.flatMap((id) => byId.get(id) ?? []);
  const usedCategories = categories.filter((c) => items.some((i) => i.categoryId === c.id));
  // Brands the shop's items use; the filter narrows tabs and search alike ("" = all brands).
  const { data: brands = [] } = useItemList("brands");
  const usedBrands = brands.filter((b) => items.some((i) => i.brandId === b.id));
  const [brand, setBrand] = React.useState("");
  const brandId = usedBrands.some((b) => b.id === brand) ? brand : "";

  const [tab, setTab] = React.useState<string | null>(null);
  const tabs = [
    ...(favourites.length ? [{ id: "favourites", label: t("pos:tabs.favourites") }] : []),
    { id: "all", label: t("pos:tabs.all") },
    ...usedCategories.map((c) => ({ id: c.id, label: c.name })),
  ];
  const activeTab = tabs.some((x) => x.id === tab) ? tab! : tabs[0]!.id;

  const listed = term
    ? (searched.data ?? [])
    : activeTab === "favourites"
      ? favourites
      : activeTab === "all"
        ? items
        : items.filter((i) => i.categoryId === activeTab);
  const shown = brandId ? listed.filter((i) => i.brandId === brandId) : listed;

  // A new tab or search starts from the top with the first page.
  const [limit, setLimit] = React.useState(PAGE);
  React.useEffect(() => {
    setLimit(PAGE);
    gridRef.current?.scrollTo({ top: 0 });
  }, [activeTab, term, brandId]);

  React.useImperativeHandle(ref, () => ({
    focusFirst: () => {
      const first = gridRef.current?.querySelector<HTMLElement>("[data-pos-card]");
      first?.focus();
      return !!first;
    },
  }));

  /** Arrow keys move between products: across the row, or a whole row up and down. */
  function onGridKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 0, ArrowUp: 0 };
    if (!(e.key in moves) || !(e.target instanceof HTMLElement) || !e.target.dataset.posCard) return;
    const grid = gridRef.current!;
    const columns =
      view === "grid" ? getComputedStyle(grid.firstElementChild ?? grid).gridTemplateColumns.split(" ").length || 1 : 1;
    const rtl = getComputedStyle(grid).direction === "rtl";
    const step = e.key === "ArrowDown" ? columns : e.key === "ArrowUp" ? -columns : moves[e.key]! * (rtl ? -1 : 1);
    const target = grid.querySelector<HTMLElement>(`[data-pos-card="${Number(e.target.dataset.posCard) + step}"]`);
    if (target) {
      e.preventDefault();
      target.focus();
      target.scrollIntoView({ block: "nearest" });
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* Phones: the tabs get a line of their own that scrolls sideways; brand and view under it. */}
      <div className="flex items-center gap-3 max-md:flex-wrap max-md:gap-y-2">
        {!term ? (
          <div
            role="tablist"
            aria-label={t("pos:tabs.label")}
            className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-0.5 max-md:-mx-4 max-md:basis-[calc(100%+2rem)] max-md:px-4 max-md:[scrollbar-width:none]"
          >
            {tabs.map((x) => (
              <button
                key={x.id}
                type="button"
                role="tab"
                aria-selected={x.id === activeTab}
                onClick={() => setTab(x.id)}
                className={cn(
                  "flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 text-caption font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500",
                  x.id === activeTab
                    ? "border-neutral-900 bg-neutral-900 text-white"
                    : "border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300 hover:bg-neutral-50",
                )}
              >
                {x.id === "favourites" && <Star className="h-3.5 w-3.5" aria-hidden="true" />}
                {x.label}
              </button>
            ))}
          </div>
        ) : (
          <p className="min-w-0 flex-1 truncate text-caption text-neutral-500 max-md:basis-full" role="status">
            {searched.isFetching && !searched.data
              ? t("pos:searching")
              : t("pos:resultsFor", { count: shown.length, search: term })}
          </p>
        )}
        {usedBrands.length > 0 && (
          <ChoiceFilter
            label={t("pos:brand.label")}
            placeholder={t("pos:brand.all")}
            options={[{ value: "", label: t("pos:brand.all") }, ...usedBrands.map((b) => ({ value: b.id, label: b.name }))]}
            value={brandId}
            onChange={setBrand}
            active={!!brandId}
          />
        )}
        <div
          className="flex shrink-0 rounded-lg border border-neutral-200 bg-white p-0.5 max-md:ms-auto"
          role="group"
          aria-label={t("pos:view.label")}
        >
          {(["grid", "list"] as const).map((v) => {
            const Icon = v === "grid" ? LayoutGrid : List;
            return (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                aria-label={t(`pos:view.${v}`)}
                title={t(`pos:view.${v}`)}
                onClick={() => setView(v)}
                className={cn(
                  "rounded-md p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500",
                  view === v ? "bg-neutral-100 text-neutral-900" : "text-neutral-400 hover:text-neutral-700",
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>

      {!term && activeTab === "favourites" && !pinned.length && (
        <p className="-mt-1 text-caption text-neutral-500">
          {t(canPin ? "pos:bestSellersHintPin" : "pos:bestSellersHint", { days: BEST_SELLERS.days })}
        </p>
      )}

      <div ref={gridRef} onKeyDown={onGridKeyDown} className="min-h-0 flex-1 overflow-y-auto pe-1">
        {all.isPending ? (
          <CatalogueSkeleton view={view} />
        ) : all.isError ? (
          <ErrorState
            title={t("pos:catalogueFailed")}
            description={t("pos:catalogueFailedHint")}
            details={ipcErrorMessage(all.error)}
            onRetry={() => void all.refetch()}
            isRetrying={all.isFetching}
          />
        ) : !items.length ? (
          <EmptyState
            icon={Package}
            title={t("pos:noItemsYet")}
            description={t("pos:noItemsYetHint")}
            action={
              onAddNew && (
                <Button onClick={() => onAddNew({})}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {t("pos:addItem")}
                </Button>
              )
            }
          />
        ) : term && searched.isError ? (
          <ErrorState
            compact
            title={t("pos:searchFailed")}
            description={ipcErrorMessage(searched.error)}
            onRetry={() => void searched.refetch()}
          />
        ) : term && !searched.data ? (
          <CatalogueSkeleton view={view} />
        ) : !shown.length ? (
          <EmptyState
            compact
            icon={SearchX}
            title={
              term
                ? t("pos:noMatch", { search: term })
                : brandId
                  ? t("pos:brand.empty", { brand: usedBrands.find((b) => b.id === brandId)?.name })
                  : t("pos:emptyCategory")
            }
            description={term ? t("pos:noMatchHint") : brandId ? t("pos:brand.emptyHint") : t("pos:emptyCategoryHint")}
            action={
              term && (onAddNew || onCustom) ? (
                <div className="flex flex-wrap justify-center gap-2">
                  {onCustom && (
                    <Button variant="outline" onClick={() => onCustom(term)}>
                      <PackagePlus className="h-4 w-4" aria-hidden="true" />
                      {t("pos:custom.sellNamed", { name: term })}
                    </Button>
                  )}
                  {onAddNew && (
                    <Button variant="outline" onClick={() => onAddNew({ name: term })}>
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      {t("pos:addNamed", { name: term })}
                    </Button>
                  )}
                </div>
              ) : undefined
            }
          />
        ) : (
          <>
            <div
              className={
                view === "grid"
                  ? "grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3"
                  : "flex flex-col divide-y divide-neutral-100 overflow-hidden rounded-lg border border-neutral-200 bg-white"
              }
            >
              {shown
                .slice(0, limit)
                .map((item, i) =>
                  view === "grid" ? (
                    <ProductCard key={item.id} item={item} index={i} onAdd={onAdd} canPin={canPin} />
                  ) : (
                    <ProductRow key={item.id} item={item} index={i} onAdd={onAdd} canPin={canPin} />
                  ),
                )}
            </div>
            {shown.length > limit && <MoreSentinel key={limit} onSeen={() => setLimit((n) => n + PAGE)} />}
          </>
        )}
      </div>
    </div>
  );
});

/** This branch's items, at its prices and with its stock (the same cache as the POS search and the cart). */
export function useSellHereItems() {
  return useQuery({ queryKey: ["items", "here", ""], queryFn: () => window.api.listItems(undefined, { sellHere: true }) });
}

/** Comes into view at the end of the rendered products: render the next page. */
function MoreSentinel({ onSeen }: { onSeen: () => void }) {
  const [ref, seen] = useSeen<HTMLDivElement>("400px");
  React.useEffect(() => {
    if (seen) onSeen();
  }, [seen, onSeen]);
  return <div ref={ref} className="h-8" aria-hidden="true" />;
}

/** How much stock this branch has, in words, and how loudly to say it. */
function useStockText(item: ItemWithStock) {
  const { t } = useTranslation("pos");
  // Expired or stopped batches can't be sold: they don't count here.
  const sellable = item.currentStock - item.cantSell;
  const status = stockStatus(sellable, item.minStockAlert);
  const label =
    status === "out"
      ? t(item.cantSell > 0 ? "stock.expired" : "stock.out")
      : status === "low"
        ? t("stock.low", { count: sellable })
        : t("stock.inStock", { count: sellable });
  return { status, label };
}

/** Short here: which other branch has it, so the cashier can tell the customer. */
function StockElsewhere({ item }: { item: ItemWithStock }) {
  const { t } = useTranslation("pos");
  const [best] = item.stockElsewhere;
  if (!best) return null;
  return (
    <span className="text-micro text-neutral-500">{t("stock.elsewhere", { count: best.qty, branch: best.branchName })}</span>
  );
}

export function StockBadge({ item }: { item: ItemWithStock }) {
  const { status, label } = useStockText(item);
  if (item.isService) return <ServiceTag />;
  if (status === "ok") return <span className="shrink-0 text-micro text-neutral-500">{label}</span>;
  const badge = (
    <span
      className={cn(
        "shrink-0 rounded px-1.5 py-0.5 text-micro font-medium",
        status === "out" ? "bg-danger-50 text-danger-700" : "bg-warning-50 text-warning-800",
      )}
    >
      {label}
    </span>
  );
  if (!item.stockElsewhere.length) return badge;
  return (
    <span className="flex shrink-0 flex-col items-end gap-0.5">
      {badge}
      <StockElsewhere item={item} />
    </span>
  );
}

/** The stock tag in a card's corner: quiet when there's enough, red when out, amber when low. */
function StockTag({ item }: { item: ItemWithStock }) {
  const { status, label } = useStockText(item);
  if (item.isService) return <ServiceTag />;
  return (
    <span
      className={cn(
        "max-w-full truncate rounded-md px-1.5 py-px text-micro font-semibold tabular-nums shadow-card",
        status === "out"
          ? "bg-danger-600 text-white"
          : status === "low"
            ? "bg-warning-500 text-white"
            : "bg-white/90 text-neutral-600",
      )}
    >
      {label}
    </span>
  );
}

/** Whole rupees without ".00" (cards are read at a glance); paisa always shown. */
const cardPrice = (paisa: number) => formatMoney(paisa, { whole: paisa % 100 === 0 });

export interface ProductProps {
  item: ItemWithStock;
  index: number;
  onAdd: (item: ItemWithStock) => void;
  canPin: boolean;
}

export function ProductCard({ item, index, onAdd, canPin }: ProductProps) {
  return (
    <div className="group relative">
      <button
        type="button"
        data-pos-card={index}
        onClick={() => onAdd(item)}
        className="flex h-full w-full flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white text-start shadow-card transition duration-150 hover:-translate-y-px hover:border-neutral-300 hover:shadow-popover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 active:translate-y-0 active:scale-[0.98]"
      >
        <span className="relative block w-full border-b border-neutral-100">
          <ItemThumb item={item} className="h-20 w-full text-headline" />
          <span className="absolute end-1.5 top-1.5 flex max-w-[calc(100%-2.5rem)] justify-end">
            <StockTag item={item} />
          </span>
        </span>
        <span className="flex w-full flex-1 flex-col items-center px-2.5 pb-3 pt-2.5 text-center">
          <span className="line-clamp-2 max-w-full text-body font-medium leading-5 text-neutral-800">{item.name}</span>
          <ItemFormula formula={item.formula} className="mt-0.5" />
          {item.sku && <span className="mt-1 max-w-full truncate text-micro tabular-nums text-neutral-500">{item.sku}</span>}
          {/* Pushed to the bottom, so prices line up across a row whatever the names' length. */}
          <span className="mt-auto w-full pt-2">
            <span className="block whitespace-nowrap rounded-md border border-accent-100 bg-accent-50 py-1 text-body font-bold tabular-nums text-accent-700">
              {cardPrice(item.salePrice)}
            </span>
          </span>
          <StockElsewhere item={item} />
        </span>
      </button>
      {canPin && <PinButton item={item} className="absolute start-1.5 top-1.5" />}
    </div>
  );
}

export function ProductRow({ item, index, onAdd, canPin }: ProductProps) {
  return (
    <div className="group flex items-center">
      <button
        type="button"
        data-pos-card={index}
        onClick={() => onAdd(item)}
        className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-start hover:bg-neutral-50 focus-visible:bg-accent-50 focus-visible:outline-none"
      >
        <ItemThumb item={item} className="h-10 w-10 rounded-md text-caption" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-body font-medium text-neutral-900">{item.name}</span>
          <ItemFormula formula={item.formula} />
          {item.sku && <span className="truncate font-mono text-micro text-neutral-500">{item.sku}</span>}
        </span>
        <StockBadge item={item} />
        <span className="w-24 shrink-0 whitespace-nowrap text-end text-body font-semibold tabular-nums text-neutral-900">
          {formatMoney(item.salePrice)}
        </span>
      </button>
      {canPin && <PinButton item={item} className="me-2" />}
    </div>
  );
}

/** Pins an item to Favourites for every till in the shop (items.manage). */
function PinButton({ item, className }: { item: ItemWithStock; className?: string }) {
  const { t } = useTranslation("pos");
  const queryClient = useQueryClient();
  const showError = useErrorToast();
  const pin = useMutation({
    mutationFn: (favourite: boolean) => window.api.setItemFavourite(item.id, favourite),
    onMutate: (favourite) => {
      queryClient.setQueryData<ItemWithStock[]>(["items", "here", ""], (list) =>
        list?.map((i) => (i.id === item.id ? { ...i, posFavourite: favourite } : i)),
      );
    },
    onError: (e) => showError(e, t("pinFailed")),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["items"] }),
  });
  const pinned = item.posFavourite;
  return (
    <button
      type="button"
      aria-pressed={pinned}
      aria-label={t(pinned ? "unpin" : "pin", { name: item.name })}
      title={t(pinned ? "unpin" : "pin", { name: item.name })}
      onClick={() => pin.mutate(!pinned)}
      className={cn(
        "rounded-full p-1.5 transition focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500",
        pinned
          ? "bg-white/90 text-amber-500 shadow-card"
          : "bg-white/90 text-neutral-400 opacity-0 shadow-card hover:text-neutral-700 group-hover:opacity-100",
        className,
      )}
    >
      <Star className="h-4 w-4" fill={pinned ? "currentColor" : "none"} aria-hidden="true" />
    </button>
  );
}

function CatalogueSkeleton({ view }: { view: "grid" | "list" }) {
  return (
    <div
      aria-hidden="true"
      className={view === "grid" ? "grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3" : "flex flex-col gap-2"}
    >
      {Array.from({ length: 12 }, (_, i) =>
        view === "grid" ? (
          <div key={i} className="overflow-hidden rounded-lg border border-neutral-200 bg-white">
            <Skeleton className="h-20 w-full rounded-none" />
            <div className="flex flex-col items-center gap-2 p-3">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-1/3" />
            </div>
          </div>
        ) : (
          <Skeleton key={i} className="h-12 w-full" />
        ),
      )}
    </div>
  );
}
