import * as React from "react";
import { useTranslation } from "react-i18next";
import { Download, Printer } from "lucide-react";
import { Button } from "@business-suite/ui";
import { dateInputValue, parseDateInputStart, parseDateInputEnd, type DateRange } from "../lib/date-range";

export interface ReportShellProps {
  title: string;
  /** Omit for a point-in-time report (e.g. Stock Summary) that has no date range to filter. */
  range?: DateRange;
  onRangeChange?: (range: DateRange) => void;
  summary?: React.ReactNode;
  onExport?: () => void;
  children: React.ReactNode;
}

/**
 * The shared shape for every Tier 1 report (brief §4.7): date range filter, one
 * summary card, a table, export/print icons. Every report screen is just this shell
 * plus its own query + column definitions — no report reimplements this chrome.
 */
export function ReportShell({ title, range, onRangeChange, summary, onExport, children }: ReportShellProps) {
  const { t } = useTranslation(["reports", "common"]);

  return (
    <div className="flex flex-col gap-6 print:gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-display text-neutral-900">{title}</h1>
        <div className="flex items-center gap-2 print:hidden">
          {onExport && (
            <Button variant="outline" size="sm" onClick={onExport}>
              <Download className="h-4 w-4" aria-hidden="true" />
              {t("common:export")}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            {t("common:print")}
          </Button>
        </div>
      </div>

      {range && onRangeChange && (
        <div className="flex items-end gap-3 print:hidden">
          <label className="flex flex-col gap-1.5 text-body text-neutral-800">
            {t("reports:shell.from")}
            <input
              type="date"
              value={dateInputValue(range.start)}
              onChange={(e) => onRangeChange({ ...range, start: parseDateInputStart(e.target.value) })}
              className="h-10 rounded border border-neutral-300 px-3 text-body"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-body text-neutral-800">
            {t("reports:shell.to")}
            <input
              type="date"
              value={dateInputValue(range.end - 1)}
              onChange={(e) => onRangeChange({ ...range, end: parseDateInputEnd(e.target.value) })}
              className="h-10 rounded border border-neutral-300 px-3 text-body"
            />
          </label>
        </div>
      )}

      {summary}

      {children}
    </div>
  );
}
