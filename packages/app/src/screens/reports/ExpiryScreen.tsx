import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { CalendarClock, ShieldCheck } from "lucide-react";
import { DataTable, EmptyState, Stat, StatCard } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { EXPIRY_WINDOWS, formatExpiry, type ExpiryWindow } from "@business-suite/core/client";
import type { ExpiryRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { BranchFilter, useBranchView } from "../../components/BranchFilter";
import { ChoiceFilter } from "../../components/ListToolbar";
import { BatchTag } from "../../components/BatchFields";
import { csvMoney } from "../../lib/csv";
import { downloadTable } from "../../lib/spreadsheet";

/**
 * Reports → Expiry (plans/research/batches-and-expiry.md, step 3): medicines that have expired or expire
 * soon, batch by batch, with who they were bought from, so they can be sold first or sent back in time.
 */
export function ExpiryScreen() {
  const { t } = useTranslation(["reports", "items", "common"]);
  const { branchId } = useBranchView();
  const [range, setRange] = React.useState<ExpiryWindow>("90");
  const query = useQuery({
    queryKey: ["reports", "expiry", range, branchId],
    queryFn: () => window.api.getExpiryReport({ window: range, branchId }),
  });
  const data = query.data;
  const state = (r: ExpiryRow) => (
    <span className="flex flex-wrap gap-1">
      <BatchTag tone={r.state}>{t(`items:batch.${r.state}`)}</BatchTag>
      {r.stopped && <BatchTag tone="stopped">{t("items:batch.stopped")}</BatchTag>}
    </span>
  );

  return (
    <ReportShell
      title={t("reports:expiry.title")}
      query={query}
      toolbar={
        <>
          <ChoiceFilter
            label={t("reports:expiry.window")}
            icon={CalendarClock}
            active={range !== "90"}
            value={range}
            onChange={setRange}
            options={EXPIRY_WINDOWS.map((w) => ({ value: w, label: t(`reports:expiry.windows.${w}`) }))}
          />
          <BranchFilter />
        </>
      }
      skeleton={{ cards: 2, columns: 7 }}
      summary={
        <StatCard className="sm:grid-cols-2">
          <Stat
            label={t("reports:expiry.expiredCount", { count: data?.expired.count ?? 0 })}
            value={formatMoney(data?.expired.value ?? 0)}
            tone={data?.expired.count ? "negative" : "neutral"}
          />
          <Stat
            label={t("reports:expiry.soonCount", { count: data?.soon.count ?? 0 })}
            value={formatMoney(data?.soon.value ?? 0)}
          />
        </StatCard>
      }
      onExport={(format) =>
        data &&
        downloadTable(
          "expiry",
          [
            { header: t("reports:expiry.item"), get: (r: ExpiryRow) => r.itemName },
            { header: t("items:batch.number"), get: (r: ExpiryRow) => r.batchNo },
            { header: t("items:batch.expiryColumn"), get: (r: ExpiryRow) => formatExpiry(r.expiresOn) },
            { header: t("reports:expiry.supplier"), get: (r: ExpiryRow) => r.supplierName ?? "" },
            { header: t("items:batch.stockColumn"), get: (r: ExpiryRow) => r.qty },
            { header: t("reports:expiry.value"), get: (r: ExpiryRow) => csvMoney(r.value) },
            { header: t("reports:expiry.state"), get: (r: ExpiryRow) => t(`items:batch.${r.state}`) },
          ],
          data.rows,
          format,
        )
      }
    >
      <DataTable<ExpiryRow>
        rows={data?.rows ?? []}
        getRowId={(r) => r.batchId}
        emptyState={
          <EmptyState
            icon={ShieldCheck}
            title={t("reports:expiry.emptyTitle")}
            description={t("reports:expiry.emptyDescription")}
          />
        }
        columns={[
          {
            key: "item",
            header: t("reports:expiry.item"),
            render: (r) => (
              <Link to={`/items/${r.itemId}`} className="font-medium hover:underline">
                {r.itemName}
              </Link>
            ),
          },
          { key: "batch", header: t("items:batch.number"), render: (r) => <span dir="ltr">{r.batchNo}</span> },
          {
            key: "expiry",
            header: t("items:batch.expiryColumn"),
            render: (r) => (
              <span dir="ltr" className="tabular-nums">
                {formatExpiry(r.expiresOn)}
              </span>
            ),
          },
          { key: "state", header: t("reports:expiry.state"), render: state },
          { key: "supplier", header: t("reports:expiry.supplier"), render: (r) => r.supplierName ?? "—" },
          { key: "qty", header: t("items:batch.stockColumn"), align: "end", render: (r) => r.qty },
          { key: "value", header: t("reports:expiry.value"), align: "end", render: (r) => formatMoney(r.value) },
        ]}
      />
    </ReportShell>
  );
}
