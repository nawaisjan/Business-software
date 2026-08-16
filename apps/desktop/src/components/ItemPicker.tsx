import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { Input } from "@business-suite/ui";
import { toRupees } from "@business-suite/types";

export interface PickedItem {
  id: string;
  name: string;
  sku: string | null;
  salePrice: number; // rupees
  purchasePrice: number; // rupees
  unitId: string | null;
  unitName: string | null;
  secondaryUnitId: string | null;
  secondaryUnitName: string | null;
  unitConversionFactor: number | null;
}

/** Shared by New Sale and Purchases — search-to-add, never a pre-filled empty row. */
export function ItemPicker({
  onSelect,
  placeholder,
}: {
  onSelect: (item: PickedItem) => void;
  placeholder?: string;
}) {
  const { t } = useTranslation("items");
  const effectivePlaceholder = placeholder ?? t("picker.placeholder");
  const [search, setSearch] = React.useState("");
  const [open, setOpen] = React.useState(false);

  const { data: results = [] } = useQuery({
    queryKey: ["items", "picker", search],
    queryFn: () => window.api.listItems(search || undefined),
    enabled: open,
  });

  const { data: units = [] } = useQuery({
    queryKey: ["units"],
    queryFn: () => window.api.listUnits(),
    enabled: open,
  });

  return (
    <div className="relative">
      <div className="relative">
        <Search
          className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400"
          aria-hidden="true"
        />
        <Input
          placeholder={effectivePlaceholder}
          className="ps-9"
          value={search}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setSearch(e.target.value);
            setOpen(true);
          }}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
        />
      </div>
      {open && results.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded border border-neutral-200 bg-white shadow-lg">
          {results.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="flex w-full items-center justify-between px-3 py-2 text-start text-body hover:bg-accent-50"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onSelect({
                    id: item.id,
                    name: item.name,
                    sku: item.sku,
                    salePrice: toRupees(item.salePrice),
                    purchasePrice: toRupees(item.purchasePrice ?? 0),
                    unitId: item.unitId,
                    unitName: units.find((u) => u.id === item.unitId)?.name ?? null,
                    secondaryUnitId: item.secondaryUnitId,
                    secondaryUnitName: units.find((u) => u.id === item.secondaryUnitId)?.name ?? null,
                    unitConversionFactor: item.unitConversionFactor,
                  });
                  setSearch("");
                  setOpen(false);
                }}
              >
                <span>{item.name}</span>
                <span className="text-caption text-neutral-500">
                  {t("picker.stock", { count: item.currentStock })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
