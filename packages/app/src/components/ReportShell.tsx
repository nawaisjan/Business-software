import * as React from "react";
import { useTranslation } from "react-i18next";
import { Printer } from "lucide-react";
import { Button, Skeleton, SkeletonRows } from "@business-suite/ui";
import { LoadingBlock, QueryErrorState, type QueryLike } from "./QueryStates";
import { ExportMenu } from "./ExportMenu";
import { PageHeader, type PageTab } from "./PageHeader";
import type { BackTarget } from "./BackLink";
import { DateRangeButton } from "./ListToolbar";
import type { TableFormat } from "../lib/spreadsheet";
import type { DateRange } from "../lib/date-range";

export interface ReportShellProps {
  title: string;
  /** Omit for a point-in-time report (e.g. Stock Summary) that has no date range to filter. */
  range?: DateRange;
  onRangeChange?: (range: DateRange) => void;
  summary?: React.ReactNode;
  onExport?: (format: TableFormat) => void;
  /** Chips in the header row after the date (account, party, compare); always shown, even while loading or after an error. */
  filters?: React.ReactNode;
  /** Extra header buttons before Export / Print (New entry, Collection list). */
  actions?: React.ReactNode;
  /** A view switch under the header (All / To remind, Items / Bills). */
  toolbar?: React.ReactNode;
  /** Where the back arrow goes; Reports unless the report is opened from elsewhere. */
  back?: BackTarget;
  /** Shown as a tab of another page (Items → Reorder) instead of a report with a back arrow. */
  tabs?: PageTab[];
  /**
   * The report's main query. While it has no data yet, the summary and table are replaced by
   * skeletons (never fake zeros); if it failed with no data, by an error with Retry.
   * Background refetch failures keep the data on screen. Export is enabled only once it has data.
   */
  query?: QueryLike & { data: unknown };
  /** Skeleton shape while loading: whether there is a summary strip (cards > 0) and the table columns. */
  skeleton?: { cards?: number; columns?: number };
  children: React.ReactNode;
}

/**
 * The shared shape for every report (brief §4.7): the one-row page header (back to Reports,
 * date, filters, export, print), one summary, a table. Every report screen is just this shell
 * plus its own query + column definitions — no report reimplements this chrome.
 */
export function ReportShell({
  title,
  range,
  onRangeChange,
  summary,
  onExport,
  filters,
  actions,
  toolbar,
  back,
  tabs,
  query,
  skeleton,
  children,
}: ReportShellProps) {
  const { t } = useTranslation(["reports", "common"]);
  const hasData = !query || query.data !== undefined;
  const failed = !hasData && !!query?.error;
  const cards = skeleton?.cards ?? 1;

  return (
    <div className="flex flex-col gap-4 print:gap-3">
      <PageHeader
        title={title}
        back={tabs ? undefined : (back ?? { to: "/reports", label: t("reports:shell.back") })}
        tabs={tabs}
        toolbar={
          (range && onRangeChange) || filters ? (
            <>
              {range && onRangeChange && <DateRangeButton range={range} onChange={onRangeChange} />}
              {filters}
            </>
          ) : undefined
        }
        actions={
          <>
            {actions}
            {onExport && <ExportMenu onExport={onExport} disabled={query?.data === undefined} />}
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="h-4 w-4" aria-hidden="true" />
              {t("common:print")}
            </Button>
          </>
        }
      />

      {toolbar && <div className="print:hidden">{toolbar}</div>}

      {hasData ? (
        <>
          {summary}
          {children}
        </>
      ) : failed ? (
        <QueryErrorState query={query!} />
      ) : (
        <LoadingBlock className="flex flex-col gap-6">
          {cards > 0 && <Skeleton className="h-28 w-full rounded-xl" />}
          <SkeletonRows columns={skeleton?.columns} />
        </LoadingBlock>
      )}
    </div>
  );
}
