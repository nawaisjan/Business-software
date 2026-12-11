import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Inbox, Printer, Save, ScanLine } from "lucide-react";
import { Button, Card, CardHeader, CardTitle, Checkbox, Input, Select, useToast } from "@business-suite/ui";
import { DRAWER_MODES, LABEL_SIZES, labelSizeMm, type DeviceSettings } from "@business-suite/core/client";
import { useDeviceSettings } from "../lib/device-settings";
import { ipcErrorMessage } from "../lib/errors";
import { useErrorToast } from "../lib/use-error-toast";
import { PrintOverlay } from "./PrintOverlay";
import { ReceiptPaper } from "./ReceiptView";
import { useReportUnsaved } from "../lib/unsaved-changes";

/** Select value for "no printer: use the print dialog" (Radix Select can't use ""). */
const DIALOG = "__dialog__";

/** Printer choices: "ask with the dialog", the computer's printers, and a saved one that's gone. */
function printerOptions(printers: { name: string; displayName: string; isDefault: boolean }[], saved: string, t: TFunction) {
  const options = [{ value: DIALOG, label: t("settings:devices.askEachTime") }];
  for (const p of printers)
    options.push({
      value: p.name,
      label: p.isDefault ? t("settings:devices.defaultPrinter", { name: p.displayName }) : p.displayName,
    });
  if (saved && !printers.some((p) => p.name === saved))
    options.push({
      value: saved,
      label: t("settings:devices.notFound", { name: saved }),
    });
  return options;
}

/**
 * Printers, cash drawer and scanner for THIS computer (plans/research/hardware.md) — saved
 * on this computer only, so every till can have its own devices.
 */
export function DeviceSettingsCard() {
  const { t } = useTranslation(["settings", "barcode", "common"]);
  const toast = useToast();
  const showError = useErrorToast();
  const queryClient = useQueryClient();
  const saved = useDeviceSettings();
  const [draft, setDraft] = React.useState<DeviceSettings>(saved);
  const [testing, setTesting] = React.useState<"receipt" | "label" | null>(null);
  React.useEffect(() => setDraft(saved), [saved]);
  const { data: printers = [], refetch: refreshPrinters } = useQuery({
    queryKey: ["printers"],
    queryFn: () => window.api.listPrinters(),
  });
  const set = <K extends keyof DeviceSettings>(key: K, value: DeviceSettings[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  useReportUnsaved(dirty);
  const testLabel = labelSizeMm(saved.labelSize);

  const save = useMutation({
    mutationFn: () => window.api.saveDeviceSettings(draft),
    onSuccess: (s) => {
      queryClient.setQueryData(["device-settings"], s);
      toast.success(t("settings:devices.saved"));
    },
  });
  const drawerTest = useMutation({
    mutationFn: () => window.api.openCashDrawer("manual"),
    onSuccess: () => toast.success(t("settings:devices.drawerOpened")),
    onError: (e) => showError(e, t("settings:devices.drawerFailed")),
  });

  const checkbox = (key: "autoPrintReceipt" | "openDrawerOnCash", label: string) => (
    <Checkbox checked={draft[key]} onChange={(e) => set(key, e.target.checked)} label={label} />
  );

  return (
    <Card className="flex flex-col gap-6">
      <CardHeader>
        <CardTitle>{t("settings:devices.title")}</CardTitle>
        <p className="text-caption text-neutral-500">{t("settings:devices.description")}</p>
      </CardHeader>

      <section className="flex flex-col gap-3">
        <h3 className="flex items-center gap-2 text-body font-semibold text-neutral-900">
          <Printer className="h-4 w-4" aria-hidden="true" />
          {t("settings:devices.receipts")}
        </h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Select
            label={t("settings:devices.receiptPrinter")}
            value={draft.receiptPrinter || DIALOG}
            onValueChange={(v) => set("receiptPrinter", v === DIALOG ? "" : v)}
            options={printerOptions(printers, saved.receiptPrinter, t)}
          />
          <Select
            label={t("settings:devices.paperWidth")}
            value={String(draft.receiptWidth)}
            onValueChange={(v) => set("receiptWidth", Number(v) as 58 | 80)}
            options={[
              { value: "80", label: t("settings:devices.width80") },
              { value: "58", label: t("settings:devices.width58") },
            ]}
          />
          <Select
            label={t("settings:devices.copies")}
            value={String(draft.receiptCopies)}
            onValueChange={(v) => set("receiptCopies", Number(v))}
            options={[1, 2, 3].map((n) => ({
              value: String(n),
              label: String(n),
            }))}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {checkbox("autoPrintReceipt", t("settings:devices.autoPrint"))}
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => void refreshPrinters()}>
              {t("settings:devices.refresh")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={dirty}
              title={dirty ? t("settings:devices.saveFirst") : undefined}
              onClick={() => setTesting("receipt")}
            >
              {t("settings:devices.testPrint")}
            </Button>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-3 border-t border-neutral-100 pt-5">
        <h3 className="flex items-center gap-2 text-body font-semibold text-neutral-900">
          <Inbox className="h-4 w-4" aria-hidden="true" />
          {t("settings:devices.drawer")}
        </h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Select
            label={t("settings:devices.drawerMode")}
            value={draft.drawer}
            onValueChange={(v) => set("drawer", v as DeviceSettings["drawer"])}
            options={DRAWER_MODES.map((m) => ({
              value: m,
              label: t(`settings:devices.drawerModes.${m}`),
            }))}
          />
          {draft.drawer === "network" && (
            <>
              <Input
                label={t("settings:devices.drawerHost")}
                value={draft.drawerHost}
                onChange={(e) => set("drawerHost", e.target.value)}
                placeholder="192.168.1.50"
              />
              <Input
                label={t("settings:devices.drawerPort")}
                type="number"
                min={1}
                max={65535}
                value={draft.drawerPort}
                onChange={(e) => set("drawerPort", Number(e.target.value) || 9100)}
              />
            </>
          )}
        </div>
        <p className="text-caption text-neutral-500">{t(`settings:devices.drawerHints.${draft.drawer}`)}</p>
        {draft.drawer === "network" && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            {checkbox("openDrawerOnCash", t("settings:devices.openOnCash"))}
            <Button
              variant="outline"
              size="sm"
              disabled={dirty}
              title={dirty ? t("settings:devices.saveFirst") : undefined}
              isLoading={drawerTest.isPending}
              onClick={() => drawerTest.mutate()}
            >
              {t("settings:devices.testDrawer")}
            </Button>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3 border-t border-neutral-100 pt-5">
        <h3 className="flex items-center gap-2 text-body font-semibold text-neutral-900">
          <Printer className="h-4 w-4" aria-hidden="true" />
          {t("settings:devices.labels")}
        </h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Select
            label={t("settings:devices.labelPrinter")}
            value={draft.labelPrinter || DIALOG}
            onValueChange={(v) => set("labelPrinter", v === DIALOG ? "" : v)}
            options={printerOptions(printers, saved.labelPrinter, t)}
          />
          <Select
            label={t("settings:devices.labelSize")}
            value={draft.labelSize}
            onValueChange={(v) => set("labelSize", v as DeviceSettings["labelSize"])}
            options={LABEL_SIZES.map((s) => ({
              value: s,
              label: t(`barcode:sizes.${s}`),
            }))}
          />
          <div className="flex items-end">
            <Button variant="outline" size="sm" disabled={dirty || draft.labelSize === "a4"} onClick={() => setTesting("label")}>
              {t("settings:devices.testLabel")}
            </Button>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-3 border-t border-neutral-100 pt-5">
        <h3 className="flex items-center gap-2 text-body font-semibold text-neutral-900">
          <ScanLine className="h-4 w-4" aria-hidden="true" />
          {t("settings:devices.scanner")}
        </h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Input
            label={t("settings:devices.scannerSpeed")}
            type="number"
            min={10}
            max={200}
            value={draft.scannerMaxGapMs}
            onChange={(e) => set("scannerMaxGapMs", Math.min(200, Math.max(10, Number(e.target.value) || 40)))}
            hint={t("settings:devices.scannerSpeedHint")}
          />
          <Input
            label={t("settings:devices.scannerMinLength")}
            type="number"
            min={3}
            max={30}
            value={draft.scannerMinLength}
            onChange={(e) => set("scannerMinLength", Math.min(30, Math.max(3, Number(e.target.value) || 4)))}
          />
          <ScannerTester maxGapMs={draft.scannerMaxGapMs} />
        </div>
      </section>

      <div className="flex items-center justify-end gap-3 border-t border-neutral-100 pt-5">
        {save.error && (
          <p role="alert" className="text-caption text-danger-600">
            {ipcErrorMessage(save.error)}
          </p>
        )}
        <Button disabled={!dirty} isLoading={save.isPending} onClick={() => save.mutate()}>
          <Save className="h-4 w-4" aria-hidden="true" />
          {t("common:save")}
        </Button>
      </div>

      {testing === "receipt" && (
        <PrintOverlay kind="receipt" onDone={() => setTesting(null)}>
          <ReceiptPaper
            printerType="thermal"
            meta={<p className="text-caption text-neutral-500">{t("settings:devices.testReceiptTitle")}</p>}
          >
            <p className="text-center text-body">
              {t("settings:devices.testReceiptBody", {
                width: saved.receiptWidth,
              })}
            </p>
            <p className="text-center text-body" dir="rtl">
              {t("settings:devices.testReceiptUrdu")}
            </p>
          </ReceiptPaper>
        </PrintOverlay>
      )}
      {testing === "label" && testLabel && (
        <PrintOverlay kind="label" onDone={() => setTesting(null)}>
          <div
            className="flex items-center justify-center border border-dashed text-body"
            style={{
              width: `${testLabel.width}mm`,
              height: `${testLabel.height}mm`,
            }}
          >
            {t("settings:devices.testLabelText")}
          </div>
        </PrintOverlay>
      )}
    </Card>
  );
}

/** Scan something into this box: shows the code and how fast the keys came. */
function ScannerTester({ maxGapMs }: { maxGapMs: number }) {
  const { t } = useTranslation("settings");
  const [value, setValue] = React.useState("");
  const [result, setResult] = React.useState<{
    code: string;
    gap: number;
  } | null>(null);
  const times = React.useRef<number[]>([]);
  return (
    <div>
      <Input
        label={t("settings:devices.scannerTest")}
        value={value}
        placeholder={t("settings:devices.scannerTestPlaceholder")}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            const ts = times.current;
            const gap = ts.length > 1 ? Math.round((ts[ts.length - 1]! - ts[0]!) / (ts.length - 1)) : 0;
            setResult({ code: value, gap });
            setValue("");
            times.current = [];
          } else if (e.key.length === 1) times.current.push(performance.now());
        }}
      />
      {result && (
        <p
          role="status"
          className={result.gap <= maxGapMs ? "mt-1 text-caption text-success-700" : "mt-1 text-caption text-warning-700"}
        >
          {t(result.gap <= maxGapMs ? "settings:devices.scanOk" : "settings:devices.scanSlow", {
            code: result.code,
            gap: result.gap,
          })}
        </p>
      )}
    </div>
  );
}
