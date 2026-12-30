import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ItemListKind } from "@business-suite/core/client";
import type { Brand, Category, Unit } from "@business-suite/db";

type Entry = { id: string; name: string; archivedAt: number | null };
type Rows = { categories: Category[]; brands: Brand[]; units: Unit[] };

const LOADERS: { [K in ItemListKind]: () => Promise<Rows[K]> } = {
  categories: () => window.api.listCategories(),
  brands: () => window.api.listBrands(),
  units: () => window.api.listUnits(),
};

/** One of Settings → Items' lists (archived entries included); the query key is the list's name. */
export function useItemList<K extends ItemListKind>(kind: K, enabled = true) {
  return useQuery<Rows[K]>({ queryKey: [kind], queryFn: LOADERS[kind], enabled });
}

/**
 * How many decimals a quantity in a unit may have (plans/research/selling-in-parts.md): 0 = whole numbers,
 * also for an item without a unit. The backend checks it too.
 */
export function useUnitDecimals(): (unitId: string | null | undefined) => number {
  const { data: units = [] } = useItemList("units");
  return (unitId) => units.find((u) => u.id === unitId)?.decimals ?? 0;
}

/** "Grocery › Tea" for a category inside another; just the name otherwise. */
export function categoryPath(category: Pick<Category, "name" | "parentId">, all: Pick<Category, "id" | "name">[]): string {
  const parent = category.parentId ? all.find((c) => c.id === category.parentId) : undefined;
  return parent ? `${parent.name} › ${category.name}` : category.name;
}

/** Picker choices: active entries, plus the current one even if archived (so it still shows). */
export function pickerOptions<T extends Entry>(rows: T[], current?: string | null, label: (row: T) => string = (r) => r.name) {
  return rows
    .filter((r) => r.archivedAt == null || r.id === current)
    .map((r) => ({ value: r.id, label: label(r) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** "+ New category" from a picker: adds the entry and refreshes the list. */
export function useAddListEntry(kind: ItemListKind) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (name: string) => window.api.saveItemListEntry({ kind, name }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [kind] }),
  });
  return mutation.mutateAsync;
}
