import * as React from "react";
import { useTranslation } from "react-i18next";
import { MapPin } from "lucide-react";
import { ChoiceFilter } from "./ListToolbar";

/** Filter values that can't clash with a real area (areas are saved trimmed). */
const ALL_AREAS = " all";
const NO_AREA = " none";

/**
 * Narrowing a list of parties to one area or route (plans/research/khata.md): the areas in
 * use, the choice, whether a row matches, and its label ("All areas", "No area", "Saddar").
 */
export function useAreaFilter(rows: { area: string | null }[]) {
  const { t } = useTranslation("parties");
  const [area, setArea] = React.useState(ALL_AREAS);
  const areas = [...new Set(rows.map((r) => r.area).filter((a): a is string => !!a))].sort((a, b) => a.localeCompare(b));
  return {
    area,
    setArea,
    areas,
    isFiltered: area !== ALL_AREAS,
    label: area === ALL_AREAS ? t("allAreas") : area === NO_AREA ? t("noArea") : area,
    matches: (row: { area: string | null }) => area === ALL_AREAS || (area === NO_AREA ? !row.area : row.area === area),
  };
}

/** The area chip; hidden while no party has an area. */
export function AreaFilter({ filter }: { filter: ReturnType<typeof useAreaFilter> }) {
  const { t } = useTranslation("parties");
  if (filter.areas.length === 0) return null;
  return (
    <ChoiceFilter
      label={t("areaFilter")}
      icon={MapPin}
      active={filter.isFiltered}
      value={filter.area}
      onChange={filter.setArea}
      options={[
        { value: ALL_AREAS, label: t("allAreas") },
        ...filter.areas.map((a) => ({ value: a, label: a })),
        { value: NO_AREA, label: t("noArea") },
      ]}
    />
  );
}
