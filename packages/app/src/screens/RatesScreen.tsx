import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { MessageCircle, Package, Printer, Save, Tags } from "lucide-react";
import { Button, DataTable, EmptyState, Input, Select, SkeletonRows, cn, useToast } from "@business-suite/ui";
import { formatMoney, now, toPaisa, toRupees } from "@business-suite/types";
import type { ChangeRatesInput, ItemWithStock } from "@business-suite/core";
import { movedPrice, whatsAppUrl } from "@business-suite/core/client";
import { PageHeader } from "../components/PageHeader";
import { ChoiceFilter, SearchBox } from "../components/ListToolbar";
import { QueryView } from "../components/QueryStates";
import { PrintOverlay } from "../components/PrintOverlay";
import { ReceiptPaper } from "../components/ReceiptView";
import { categoryPath, pickerOptions, useItemList } from "../lib/item-lists";
import { useBillDesign } from "../lib/bill";
import { formatDateLabel } from "../lib/date-range";
import { invalidateBusinessData } from "../lib/invalidate";
import { useCan } from "../lib/use-can";
import { useErrorToast } from "../lib/use-error-toast";
import { useUndoAction } from "../lib/use-undo-action";

const ANY = " any";
const ROUNDING = ["0", "1", "5", "10"] as const;
type Rounding = (typeof ROUNDING)[number];

/** A typed new price in paisa; null when blank or not a price. */
function typedPrice(typed: string | undefined): number | null {
  if (!typed?.trim()) return null;
  const n = Number(typed);
  return Number.isFinite(n) && n >= 0 ? toPaisa(n) : null;
}

/**
 * Today's rates (plans/research/kiryana.md K1): change many sale prices at once, by hand or by
 * rupees / percent with rounding; see the change and a below-cost warning before saving; undo right
 * after; print or WhatsApp the rate list. Prices are this till's branch prices.
 */
export function RatesScreen() {
  const { t } = useTranslation(["items", "common"]);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const undoAction = useUndoAction();
  const canSeeCosts = useCan("costs.view");
  const { data: units = [] } = useItemList("units");
  const { data: categories = [] } = useItemList("categories");

  const itemsQuery = useQuery({
    queryKey: ["items", "sell-here"],
    queryFn: () => window.api.listItems(undefined, { sellHere: true }),
  });
  const partUnits = React.useMemo(() => new Set(units.filter((u) => u.decimals > 0).map((u) => u.id)), [units]);
  const hasLoose = (itemsQuery.data ?? []).some((i) => i.unitId && partUnits.has(i.unitId));
  const [scope, setScope] = React.useState<"loose" | "all" | null>(null);
  const shownScope = scope ?? (hasLoose ? "loose" : "all");
  const [categoryId, setCategoryId] = React.useState(ANY);
  const [search, setSearch] = React.useState("");
  const [edits, setEdits] = React.useState<Record<string, string>>({});
  const [by, setBy] = React.useState("");
  const [mode, setMode] = React.useState<"rs" | "pct">("pct");
  const [rounding, setRounding] = React.useState<Rounding>("1");
  const [printing, setPrinting] = React.useState(false);

  /** What an item cost (average, else purchase price); null for staff who can't see costs. */
  const costOf = (i: ItemWithStock) => (canSeeCosts ? (i.averageCost ?? i.purchasePrice) : null);
  const unitName = (i: ItemWithStock) => units.find((u) => u.id === i.unitId)?.name ?? null;
  const rows = (itemsQuery.data ?? []).filter(
    (i) =>
      !i.isService &&
      (shownScope === "all" || (i.unitId != null && partUnits.has(i.unitId))) &&
      (categoryId === ANY || i.categoryId === categoryId) &&
      (!search.trim() || i.name.toLowerCase().includes(search.trim().toLowerCase())),
  );
  const changes = (itemsQuery.data ?? []).flatMap((i) => {
    const price = typedPrice(edits[i.id]);
    return price != null && price !== i.salePrice ? [{ item: i, price }] : [];
  });
  const badTyped = Object.values(edits).some((typed) => typed.trim() && typedPrice(typed) == null);

  const save = useMutation({
    mutationFn: (input: ChangeRatesInput) => window.api.changeRates(input),
    onSuccess: (result) => {
      setEdits({});
      invalidateBusinessData(queryClient);
      if (result.changed.length) {
        const putBack: ChangeRatesInput = {
          undo: true,
          changes: result.changed.map((c) => ({
            itemId: c.itemId,
            salePrice: toRupees(c.oldPrice),
            expected: toRupees(c.newPrice),
          })),
        };
        toast.success(t("items:rates.saved", { count: result.changed.length }), {
          action: undoAction(() => window.api.changeRates(putBack), t("items:rates.undone")),
        });
      }
      if (result.skipped.length) toast.error(t("items:rates.skipped", { count: result.skipped.length }));
    },
    onError: (e) => showError(e),
  });

  function applyToShown() {
    const amount = Number(by);
    if (!by.trim() || !Number.isFinite(amount)) return;
    setEdits((prev) => ({
      ...prev,
      ...Object.fromEntries(rows.map((i) => [i.id, String(toRupees(movedPrice(i.salePrice, amount, mode, Number(rounding))))])),
    }));
  }

  const rateText = () =>
    [
      t("items:rates.whatsappTitle", { date: formatDateLabel(now()) }),
      ...rows.map((i) => `${i.name}: ${formatMoney(i.salePrice)}${unitName(i) ? ` / ${unitName(i)}` : ""}`),
    ].join("\n");
  async function sendOnWhatsApp() {
    try {
      await window.api.openExternal(whatsAppUrl(rateText()));
    } catch (e) {
      showError(e);
    }
  }
  const unsaved = changes.length > 0;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t("items:rates.title")}
        back={{ to: "/items", label: t("items:detail.back") }}
        search={<SearchBox value={search} placeholder={t("items:searchPlaceholder")} onSearch={setSearch} />}
        toolbar={
          <>
            <ChoiceFilter
              label={t("items:rates.show")}
              icon={Package}
              active={shownScope !== "all"}
              value={shownScope}
              onChange={(v) => setScope(v as "loose" | "all")}
              options={[
                { value: "loose", label: t("items:rates.looseItems") },
                { value: "all", label: t("items:rates.allItems") },
              ]}
            />
            {categories.length > 0 && (
              <ChoiceFilter
                label={t("items:form.category")}
                icon={Tags}
                active={categoryId !== ANY}
                value={categoryId}
                onChange={setCategoryId}
                options={[
                  { value: ANY, label: t("items:filters.allCategories") },
                  ...pickerOptions(categories, categoryId, (c) => categoryPath(c, categories)),
                ]}
              />
            )}
          </>
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={unsaved || rows.length === 0}
              title={unsaved ? t("items:rates.saveFirst") : undefined}
              onClick={() => setPrinting(true)}
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              {t("items:rates.print")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={unsaved || rows.length === 0}
              title={unsaved ? t("items:rates.saveFirst") : undefined}
              onClick={() => void sendOnWhatsApp()}
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              {t("items:rates.whatsapp")}
            </Button>
            <Button
              size="sm"
              disabled={!unsaved || badTyped}
              isLoading={save.isPending}
              onClick={() =>
                save.mutate({
                  changes: changes.map((c) => ({
                    itemId: c.item.id,
                    salePrice: toRupees(c.price),
                    expected: toRupees(c.item.salePrice),
                  })),
                })
              }
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {t("items:rates.save", { count: changes.length })}
            </Button>
          </>
        }
      />

      <QueryView query={itemsQuery} loading={<SkeletonRows rows={8} columns={4} />}>
        {(all) =>
          all.length === 0 ? (
            <EmptyState
              icon={Package}
              title={t("items:rates.emptyTitle")}
              description={t("items:rates.emptyDescription")}
              action={<Button onClick={() => navigate("/items?new=1")}>{t("items:addItem")}</Button>}
            />
          ) : (
            <>
              <form
                className="flex flex-wrap items-end gap-2 rounded-lg border border-neutral-200 bg-white p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  applyToShown();
                }}
              >
                <p className="w-full text-body font-medium text-neutral-800">
                  {t("items:rates.changeShown", { count: rows.length })}
                </p>
                <Input
                  className="h-9 w-28"
                  type="number"
                  step="any"
                  aria-label={t("items:rates.by")}
                  placeholder={mode === "pct" ? "5" : "10"}
                  value={by}
                  onChange={(e) => setBy(e.target.value)}
                />
                <div className="w-24">
                  <Select
                    aria-label={t("items:rates.byWhat")}
                    value={mode}
                    onValueChange={(v) => setMode(v as "rs" | "pct")}
                    options={[
                      { value: "pct", label: "%" },
                      { value: "rs", label: "Rs" },
                    ]}
                  />
                </div>
                <div className="w-44">
                  <Select
                    aria-label={t("items:rates.roundTo")}
                    value={rounding}
                    onValueChange={(v) => setRounding(v as Rounding)}
                    options={ROUNDING.map((step) => ({
                      value: step,
                      label: step === "0" ? t("items:rates.noRounding") : t("items:rates.roundStep", { amount: step }),
                    }))}
                  />
                </div>
                <Button type="submit" variant="outline" size="sm" disabled={!by.trim() || rows.length === 0}>
                  {t("items:rates.apply")}
                </Button>
                <p className="w-full text-caption text-neutral-500">{t("items:rates.applyHint")}</p>
              </form>

              {rows.length === 0 ? (
                <EmptyState
                  icon={Package}
                  title={t("items:rates.noneShownTitle")}
                  description={t("items:rates.noneShownDescription")}
                  action={
                    <Button
                      variant="outline"
                      onClick={() => {
                        setScope("all");
                        setCategoryId(ANY);
                        setSearch("");
                      }}
                    >
                      {t("items:rates.showAll")}
                    </Button>
                  }
                />
              ) : (
                <DataTable<ItemWithStock>
                  rows={rows}
                  getRowId={(i) => i.id}
                  columns={[
                    {
                      key: "name",
                      header: t("items:rates.columns.item"),
                      render: (i) => (
                        <span className="flex flex-col">
                          <span className="font-medium text-neutral-900">{i.name}</span>
                          {unitName(i) && <span className="text-caption text-neutral-500">{unitName(i)}</span>}
                        </span>
                      ),
                    },
                    ...(canSeeCosts
                      ? [
                          {
                            key: "cost",
                            header: t("items:rates.columns.cost"),
                            align: "end" as const,
                            mobile: "labelled" as const,
                            render: (i: ItemWithStock) => {
                              const cost = costOf(i);
                              return cost != null ? formatMoney(cost) : "—";
                            },
                          },
                        ]
                      : []),
                    {
                      key: "now",
                      header: t("items:rates.columns.now"),
                      align: "end",
                      mobile: "labelled",
                      mobileRender: (i) => {
                        const cost = costOf(i);
                        return (
                          <>
                            {formatMoney(i.salePrice)}
                            {cost != null && i.salePrice < cost && (
                              <span className="ms-1 font-medium text-danger-600">{t("items:rates.belowCost")}</span>
                            )}
                          </>
                        );
                      },
                      render: (i) => {
                        const cost = costOf(i);
                        return (
                          <span className="inline-flex flex-col items-end">
                            {formatMoney(i.salePrice)}
                            {cost != null && i.salePrice < cost && (
                              <span className="text-caption font-medium text-danger-600">{t("items:rates.belowCost")}</span>
                            )}
                          </span>
                        );
                      },
                    },
                    {
                      key: "new",
                      header: t("items:rates.columns.new"),
                      align: "end",
                      mobile: "labelled",
                      render: (i) => {
                        const typed = edits[i.id] ?? "";
                        const bad = typed.trim() !== "" && typedPrice(typed) == null;
                        return (
                          <Input
                            className={cn("h-8 w-28 text-end", bad && "border-danger-500 focus-visible:ring-danger-500")}
                            type="number"
                            step="0.01"
                            min={0}
                            aria-label={t("items:rates.newFor", { name: i.name })}
                            aria-invalid={bad || undefined}
                            placeholder={String(toRupees(i.salePrice))}
                            value={typed}
                            onChange={(e) => setEdits((prev) => ({ ...prev, [i.id]: e.target.value }))}
                          />
                        );
                      },
                    },
                    {
                      key: "change",
                      header: t("items:rates.columns.change"),
                      align: "end",
                      mobile: "value",
                      render: (i) => {
                        const price = typedPrice(edits[i.id]);
                        if (price == null || price === i.salePrice) return <span className="text-neutral-400">—</span>;
                        const diff = price - i.salePrice;
                        const cost = costOf(i);
                        return (
                          <span className="flex flex-col items-end">
                            <span className={diff > 0 ? "text-success-700" : "text-danger-600"}>
                              {diff > 0 ? "+" : "−"}
                              {formatMoney(Math.abs(diff))}
                              {i.salePrice > 0 && ` (${diff > 0 ? "+" : "−"}${Math.abs((diff / i.salePrice) * 100).toFixed(1)}%)`}
                            </span>
                            {cost != null && price < cost && (
                              <span className="text-caption font-medium text-danger-600">{t("items:rates.belowCost")}</span>
                            )}
                          </span>
                        );
                      },
                    },
                  ]}
                />
              )}
            </>
          )
        }
      </QueryView>

      {printing && (
        <PrintOverlay kind="receipt" onDone={() => setPrinting(false)}>
          <RateListPaper rows={rows.map((i) => ({ id: i.id, name: i.name, unit: unitName(i), price: i.salePrice }))} />
        </PrintOverlay>
      )}
    </div>
  );
}

/** The rate list on till paper, in the bill language: shop header, today's date, one line per item. */
function RateListPaper({ rows }: { rows: { id: string; name: string; unit: string | null; price: number }[] }) {
  const { t } = useBillDesign();
  const { data: status } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  return (
    <ReceiptPaper
      bill
      printerType={status?.business.printerPreference ?? "a4"}
      meta={
        <>
          <p className="mt-1 text-body font-semibold">{t("rateList.title")}</p>
          <p className="text-caption">{formatDateLabel(now())}</p>
        </>
      }
    >
      <div className="flex flex-col gap-1">
        {rows.map((r) => (
          <div key={r.id} className="flex items-baseline justify-between gap-3">
            <span>{r.name}</span>
            <span className="whitespace-nowrap font-medium">
              {formatMoney(r.price)}
              {r.unit && ` / ${r.unit}`}
            </span>
          </div>
        ))}
      </div>
    </ReceiptPaper>
  );
}
