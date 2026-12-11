import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Barcode as BarcodeIcon, Printer } from "lucide-react";
import { Button, Input, Card, EmptyState, Select, cn, useToast } from "@business-suite/ui";
import { LABEL_SIZES, labelSizeMm, type LabelSize } from "@business-suite/core/client";
import { formatMoney } from "@business-suite/types";
import { ItemPicker, type PickedItem } from "../components/ItemPicker";
import { useErrorToast } from "../lib/use-error-toast";
import { useDeviceSettings } from "../lib/device-settings";
import { usePrint } from "../lib/printing";
import { PageHeader } from "../components/PageHeader";
import { Barcode } from "../components/Barcode";

/** Most labels printed at once (one page each on a roll). */
const MAX_LABELS = 500;

function BarcodeLabel({
  code,
  header,
  line1,
  line2,
  size,
}: {
  code: string;
  header: string;
  line1: string;
  line2: string;
  size: LabelSize;
}) {
  const roll = labelSizeMm(size);

  return (
    <div
      className={cn(
        "label flex flex-col items-center justify-center gap-0.5 overflow-hidden text-center [&_svg]:max-w-full",
        roll ? "break-after-page p-1 leading-tight print:rounded-none print:border-0" : "w-56 p-3",
        "rounded border border-dashed border-neutral-300",
      )}
      style={roll ? { width: `${roll.width}mm`, height: `${roll.height}mm` } : undefined}
    >
      {header && <span className="text-caption text-neutral-700">{header}</span>}
      <Barcode
        value={code}
        width={roll && roll.width < 45 ? 1 : 1.5}
        height={roll ? Math.round(roll.height * 1.3) : 40}
        displayValue
        fontSize={roll ? 10 : 12}
        margin={roll ? 2 : 10}
      />
      {line1 && <span className="text-caption text-neutral-700">{line1}</span>}
      {line2 && <span className="text-caption text-neutral-700">{line2}</span>}
    </div>
  );
}

export function BarcodeGeneratorScreen() {
  const { t } = useTranslation(["barcode", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const [item, setItem] = React.useState<PickedItem | null>(null);
  const [header, setHeader] = React.useState("");
  const [line2, setLine2] = React.useState("");
  const [copies, setCopies] = React.useState(1);
  const device = useDeviceSettings();
  const [size, setSize] = React.useState<LabelSize | null>(null);
  const labelSize = size ?? device.labelSize;
  const roll = labelSizeMm(labelSize);
  const print = usePrint();
  const labelsRef = React.useRef<HTMLDivElement>(null);

  const assignMutation = useMutation({
    mutationFn: (itemId: string) => window.api.assignItemSku(itemId),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["items"] });
      setItem((prev) => (prev ? { ...prev, sku: updated.sku } : prev));
      toast.success(t("barcode:codeAssigned", { code: updated.sku ?? "" }));
    },
    onError: (e) => showError(e),
  });

  function handleSelectItem(picked: PickedItem) {
    setItem(picked);
    setHeader("");
    setLine2(formatMoney(picked.salePrice * 100));
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("barcode:title")}
        back={{ to: "/items", label: t("items:detail.back") }}
        actions={
          item?.sku && (
            <Button size="sm" onClick={() => void print(labelsRef.current, "label")}>
              <Printer className="h-4 w-4" aria-hidden="true" />
              {t("barcode:printLabels")}
            </Button>
          )
        }
      />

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
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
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
                  max={MAX_LABELS}
                  onChange={(e) => setCopies(Math.min(MAX_LABELS, Math.max(1, Number(e.target.value) || 1)))}
                />
                <Select
                  label={t("barcode:labelSize")}
                  value={labelSize}
                  onValueChange={(v) => setSize(v as LabelSize)}
                  options={LABEL_SIZES.map((s) => ({ value: s, label: t(`barcode:sizes.${s}`) }))}
                />
              </div>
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
        <div ref={labelsRef} className={cn("flex flex-wrap gap-4", roll && "print:block")}>
          {/* On a roll each label is its own page, exactly the label's size. */}
          {roll && <style>{`@page { size: ${roll.width}mm ${roll.height}mm; margin: 0; }`}</style>}
          {Array.from({ length: copies }).map((_, i) => (
            <BarcodeLabel key={i} code={item.sku!} header={header} line1={item.name} line2={line2} size={labelSize} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
