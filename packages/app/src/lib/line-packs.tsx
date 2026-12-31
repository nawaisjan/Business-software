import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { cn } from "@business-suite/ui";
import type { ItemPack } from "@business-suite/core";

/** A unit a bill line can be entered in: the item's own unit (no packingId) or one of its packs. */
export interface LinePack {
  packingId: string | null;
  name: string | null;
  factor: number;
}

/** Fields a pack-able bill line carries: qty always in base units, displayQty in the chosen pack. */
export interface PackedLine {
  qty: number;
  displayQty: number;
  /** The item's own unit first, then its packs; empty when it has none. Missing on drafts from before packs. */
  packs?: LinePack[];
  packingId?: string | null;
}

/** Every item's packs (Carton = 12); refreshed with the items. */
export function useItemPacks(): ItemPack[] {
  return useQuery({ queryKey: ["items", "packs"], queryFn: () => window.api.listItemPacks() }).data ?? [];
}

/** What an item can be entered in: its own unit, then its packs (smallest first); none if it has no packs. */
export function linePacksOf(itemId: string, unitName: string | null, packs: ItemPack[]): LinePack[] {
  const own = packs.filter((p) => p.itemId === itemId);
  if (own.length === 0) return [];
  return [
    { packingId: null, name: unitName, factor: 1 },
    ...own.map((p) => ({ packingId: p.id, name: p.unitName, factor: p.factor })),
  ];
}

/** Base units in the line's pack (1 for the base unit). */
export const factorOf = (line: PackedLine) => packOf(line)?.factor ?? 1;

const packOf = (line: PackedLine) => line.packs?.find((p) => p.packingId === (line.packingId ?? null));

/** The unit a line's displayQty is in: its pack's name, else the item's own unit. */
export const unitOf = (line: PackedLine & { unitName: string | null }) => packOf(line)?.name ?? line.unitName;

/** The item's unit, just picked on the bill: shown on every line of that item. */
export function withUnit<L extends PackedLine & { itemId: string; unitId: string | null; unitName: string | null }>(
  line: L,
  itemId: string,
  unit: { unitId: string; unitName: string },
): L {
  return line.itemId === itemId ? { ...line, unitId: unit.unitId, unitName: unit.unitName } : line;
}

/** The typed quantity, in the line's pack; qty follows in base units. */
export function withDisplayQty<L extends PackedLine>(line: L, displayQty: number): L {
  return { ...line, displayQty, qty: displayQty * factorOf(line) };
}

/** Another pack: the typed number stays (1 Piece → 1 Carton) and qty follows. */
export function withPack<L extends PackedLine>(line: L, packingId: string | null): L {
  return withDisplayQty({ ...line, packingId }, line.displayQty);
}

/**
 * The pack switch on a bill line ("Piece | Carton ×12"); hidden for items without packs.
 * `compact`: a small dropdown that fits in a one-row line (the register's bill).
 */
export function LinePackSwitch({
  line,
  itemName,
  onChange,
  compact,
}: {
  line: PackedLine;
  itemName: string;
  onChange: (packingId: string | null) => void;
  compact?: boolean;
}) {
  const { t } = useTranslation("items");
  const packs = line.packs ?? [];
  if (packs.length < 2) return null;
  const label = (pack: LinePack) => `${pack.name ?? t("packs.each")}${pack.factor > 1 ? ` ×${pack.factor}` : ""}`;
  if (compact) {
    // The closed box shows only the pack's name ("Thaan"): with its size too ("Thaan ×22.5") it was cut to "Thaan ×1…",
    // which reads as the wrong size. The open list, and the line's price, still show the size.
    const current = packs.find((pack) => (pack.packingId ?? "") === (line.packingId ?? "")) ?? packs[0]!;
    return (
      <span
        title={label(current)}
        className="relative flex h-8 w-full min-w-0 items-center rounded-md border border-neutral-300 bg-white ps-1.5 pe-1 text-caption text-neutral-800 focus-within:ring-2 focus-within:ring-accent-500 max-md:h-10"
      >
        <span className="min-w-0 flex-1 truncate">{current.name ?? t("packs.each")}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-neutral-500" aria-hidden="true" />
        <select
          value={line.packingId ?? ""}
          onChange={(e) => onChange(e.target.value || null)}
          aria-label={t("packs.switchFor", { name: itemName })}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        >
          {packs.map((pack) => (
            <option key={pack.packingId ?? "base"} value={pack.packingId ?? ""}>
              {label(pack)}
            </option>
          ))}
        </select>
      </span>
    );
  }
  return (
    <div
      role="group"
      aria-label={t("packs.switchFor", { name: itemName })}
      className="flex overflow-hidden rounded border border-neutral-300 text-caption"
    >
      {packs.map((pack, i) => {
        const active = pack.packingId === (line.packingId ?? null);
        return (
          <button
            key={pack.packingId ?? "base"}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(pack.packingId)}
            className={cn(
              "whitespace-nowrap px-2 py-1",
              i > 0 && "border-s border-neutral-300",
              active ? "bg-accent-100 text-accent-800" : "bg-white text-neutral-600",
            )}
          >
            {pack.name ?? t("packs.each")}
            {pack.factor > 1 && <span className="text-neutral-500"> ×{pack.factor}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Under an item name on a return or transfer: "Sold as 2 Carton ×12" when the line was entered in a pack. */
export function PackNote({
  qty,
  unitName,
  unitFactor,
  kind,
}: {
  qty: number;
  unitName: string | null;
  unitFactor: number;
  kind: "sold" | "bought" | "sent";
}) {
  const { t } = useTranslation("items");
  if (!unitName || unitFactor <= 1) return null;
  return (
    <span className="block text-caption text-neutral-500">
      {t(`packs.${kind}As`, { qty: qty / unitFactor, unit: unitName, factor: unitFactor })}
    </span>
  );
}
