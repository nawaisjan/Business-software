import { useTranslation } from "react-i18next";
import { ChevronDown, Download, FileSpreadsheet, FileText } from "lucide-react";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@business-suite/ui";
import type { TableFormat } from "../lib/spreadsheet";

/** "Export ▾ → Excel (.xlsx) / CSV": the one export control for reports and lists. */
export function ExportMenu({ onExport, disabled }: { onExport: (format: TableFormat) => void; disabled?: boolean }) {
  const { t } = useTranslation("common");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* Phones: the icon only, to keep the page's buttons on one line. */}
        <Button variant="outline" size="sm" disabled={disabled}>
          <Download className="h-4 w-4" aria-hidden="true" />
          <span className="max-md:sr-only">{t("export")}</span>
          <ChevronDown className="h-3.5 w-3.5 max-md:hidden" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => onExport("xlsx")}>
          <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
          {t("exportExcel")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onExport("csv")}>
          <FileText className="h-4 w-4" aria-hidden="true" />
          {t("exportCsv")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
