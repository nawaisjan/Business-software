import * as React from "react";
import JsBarcode from "jsbarcode";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Barcode as BarcodeIcon, Printer } from "lucide-react";
import { Button, Input, Card, EmptyState } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { ItemPicker, type PickedItem } from "../components/ItemPicker";

function BarcodeLabel({
  code,
  header,
  line1,
  line2,
}: {
  code: string;
  header: string;
  line1: string;
  line2: string;
}) {
  const svgRef = React.useRef<SVGSVGElement>(null);

  React.useEffect(() => {
    if (svgRef.current) {
      JsBarcode(svgRef.current, code, { format: "CODE128", width: 1.5, height: 40, displayValue: true, fontSize: 12 });
    }
  }, [code]);

  return (
    <div className="flex w-56 flex-col items-center gap-0.5 rounded border border-dashed border-neutral-300 p-3 text-center">
      {header && <span className="text-caption text-neutral-700">{header}</span>}
      <svg ref={svgRef} />
      {line1 && <span className="text-caption text-neutral-700">{line1}</span>}
      {line2 && <span className="text-caption text-neutral-700">{line2}</span>}
    </div>
  );
}

export function BarcodeGeneratorScreen() {
  const { t } = useTranslation(["barcode"]);
  const queryClient = useQueryClient();
  const [item, setItem] = React.useState<PickedItem | null>(null);
  const [header, setHeader] = React.useState("");
  const [line2, setLine2] = React.useState("");
  const [copies, setCopies] = React.useState(1);

  const assignMutation = useMutation({
    mutationFn: (itemId: string) => window.api.assignItemSku(itemId),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["items"] });
      setItem((prev) => (prev ? { ...prev, sku: updated.sku } : prev));
    },
  });

  function handleSelectItem(picked: PickedItem) {
    setItem(picked);
    setHeader("");
    setLine2(formatMoney(picked.salePrice * 100));
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between print:hidden">
        <h1 className="text-display text-neutral-900">{t("barcode:title")}</h1>
        {item?.sku && (
          <Button onClick={() => window.print()}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            {t("barcode:printLabels")}
          </Button>
        )}
      </div>

      <Card className="flex flex-col gap-4 print:hidden">
        <ItemPicker placeholder={t("barcode:searchPlaceholder")} onSelect={handleSelectItem} />

        {item && (
          <div className="flex flex-col gap-4">
            <p className="text-body text-neutral-700">
              {t("barcode:selected")} <span className="font-medium">{item.name}</span>
            </p>
            {!item.sku ? (
              <Button
                variant="outline"
                className="self-start"
                onClick={() => assignMutation.mutate(item.id)}
                isLoading={assignMutation.isPending}
              >
                {t("barcode:assignCode")}
              </Button>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Input
                    label={t("barcode:header")}
                    value={header}
                    onChange={(e) => setHeader(e.target.value)}
                    placeholder={t("barcode:headerPlaceholder")}
                  />
                  <Input label={t("barcode:line2")} value={line2} onChange={(e) => setLine2(e.target.value)} />
                  <Input
                    label={t("barcode:numberOfLabels")}
                    type="number"
                    min={1}
                    value={copies}
                    onChange={(e) => setCopies(Math.max(1, Number(e.target.value) || 1))}
                  />
                </div>
              </>
            )}
          </div>
        )}
      </Card>

      {!item ? (
        <div className="print:hidden">
          <EmptyState
            icon={BarcodeIcon}
            title={t("barcode:emptyState.title")}
            description={t("barcode:emptyState.description")}
          />
        </div>
      ) : item.sku ? (
        <div className="flex flex-wrap gap-4">
          {Array.from({ length: copies }).map((_, i) => (
            <BarcodeLabel key={i} code={item.sku!} header={header} line1={item.name} line2={line2} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
