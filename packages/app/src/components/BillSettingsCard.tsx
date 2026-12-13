import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import { Save } from "lucide-react";
import { Button, Card, CardHeader, CardTitle, Checkbox, Input, Select, Textarea, useToast } from "@business-suite/ui";
import { updateBillSettingsSchema, type UpdateBillSettingsInput } from "@business-suite/core/client";
import type { BusinessProfile } from "@business-suite/core";
import { BillDesignPreview, type Bill } from "../lib/bill";
import { BILL_LANGUAGE_OPTIONS } from "../lib/options";
import { useErrorToast } from "../lib/use-error-toast";
import { ToggleGroup } from "./ToggleGroup";
import { ReceiptView } from "./ReceiptView";
import { InvoiceView } from "./InvoiceView";
import { useReportUnsaved } from "../lib/unsaved-changes";

type Paper = "58" | "80" | "a4";

function formValues(business: BusinessProfile): UpdateBillSettingsInput {
  return {
    billHeader: business.billHeader ?? "",
    billFooter: business.billFooter ?? "",
    billLanguage: business.billLanguage,
    billShowLogo: business.billShowLogo,
    billShowBalance: business.billShowBalance,
    billShowSaved: business.billShowSaved,
    billAmountInWords: business.billAmountInWords,
    billSignatureLines: business.billSignatureLines,
    showSaleProfit: business.showSaleProfit,
    costHintOnSale: business.costHintOnSale,
    costHintOnPos: business.costHintOnPos,
  };
}

/**
 * A believable bill for the preview, a khata customer who pays part: the shop's own first two
 * items (so a crockery shop sees crockery), else one English and one Urdu sample name.
 */
function sampleBill(t: (key: string) => string, own: { name: string; salePrice: number }[]): Bill {
  const shopItems = own.filter((i) => i.salePrice > 0).slice(0, 2);
  const lines = (
    shopItems.length === 2
      ? shopItems.map((i, n) => ({ name: i.name, qty: n + 1, unitPrice: i.salePrice }))
      : [
          { name: t("settings:bills.sampleItem"), qty: 1, unitPrice: 45_000 },
          { name: t("settings:bills.sampleUrduItem"), qty: 2, unitPrice: 32_000 },
        ]
  ).map((l) => ({ ...l, amount: l.qty * l.unitPrice }));
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  // A small discount and a delivery charge, so "You saved" and the charges row show.
  const discount = 5_000;
  const charges = 10_000;
  const total = subtotal - discount + charges;
  const paid = Math.round(total / 2 / 100) * 100;
  const now = Date.now();
  return {
    kind: "invoice",
    number: "A-0042",
    date: now,
    time: now,
    party: { name: t("settings:bills.sampleCustomer"), phone: "0300 1234567" },
    cashierName: t("settings:bills.sampleCashier"),
    lines,
    subtotal,
    discount,
    tax: 0,
    charges,
    chargesLabel: t("settings:bills.sampleCharge"),
    dueDate: now + 15 * 86_400_000,
    total,
    payments: [{ account: t("settings:bills.sampleCash"), cash: true, amount: paid }],
    exchangeCredit: 0,
    balanceDue: total - paid,
    khata: { before: 250_000, after: 250_000 + total - paid },
  };
}

/**
 * Settings → Bills (plans/research/bills.md): the line under the shop name, closing terms,
 * bill language and switches, with a live preview at 58 mm, 80 mm and A4 before saving.
 * One setting for every till; paper width stays per computer (Devices).
 */
export function BillSettingsCard({ business }: { business: BusinessProfile }) {
  const { t } = useTranslation(["settings", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const [paper, setPaper] = React.useState<Paper>(business.printerPreference === "a4" ? "a4" : "80");
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isDirty },
  } = useForm<UpdateBillSettingsInput>({
    resolver: zodResolver(updateBillSettingsSchema),
    values: formValues(business),
    // A background refetch (another till saved, window refocused) must not wipe what's being typed.
    resetOptions: { keepDirtyValues: true },
  });
  useReportUnsaved(isDirty);

  const save = useMutation({
    mutationFn: (input: UpdateBillSettingsInput) => window.api.updateBillSettings(input),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ["onboarding-status"] });
      reset(formValues(updated));
      toast.success(t("settings:bills.saved"));
    },
    onError: (e) => showError(e),
  });

  const draft = watch();
  const { data: items = [] } = useQuery({ queryKey: ["items"], queryFn: () => window.api.listItems() });
  const bill = React.useMemo(() => sampleBill(t, items), [t, items]);

  return (
    <Card className="flex flex-col gap-4">
      <CardHeader>
        <CardTitle>{t("settings:bills.title")}</CardTitle>
        <p className="text-body text-neutral-500">{t("settings:bills.subtitle")}</p>
      </CardHeader>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <form className="flex flex-col gap-4" onSubmit={handleSubmit((values) => save.mutate(values))}>
          <Select
            label={t("settings:bills.language")}
            required
            hint={t("settings:bills.languageHint")}
            value={draft.billLanguage}
            onValueChange={(value) =>
              setValue("billLanguage", value as UpdateBillSettingsInput["billLanguage"], { shouldDirty: true })
            }
            options={BILL_LANGUAGE_OPTIONS}
          />
          <Input
            label={t("settings:bills.header")}
            maxLength={120}
            placeholder={t("settings:bills.headerPlaceholder")}
            hint={t("settings:bills.headerHint")}
            {...register("billHeader")}
            error={errors.billHeader?.message}
          />
          <Textarea
            label={t("settings:bills.footer")}
            rows={4}
            maxLength={500}
            placeholder={t("settings:bills.footerPlaceholder")}
            hint={t("settings:bills.footerHint")}
            {...register("billFooter")}
            error={errors.billFooter?.message}
          />
          <Checkbox label={t("settings:bills.showLogo")} hint={t("settings:bills.showLogoHint")} {...register("billShowLogo")} />
          <Checkbox
            label={t("settings:bills.showBalance")}
            hint={t("settings:bills.showBalanceHint")}
            {...register("billShowBalance")}
          />
          <Checkbox
            label={t("settings:bills.showSaved")}
            hint={t("settings:bills.showSavedHint")}
            {...register("billShowSaved")}
          />
          <Checkbox
            label={t("settings:bills.amountInWords")}
            hint={t("settings:bills.amountInWordsHint")}
            {...register("billAmountInWords")}
          />
          <Checkbox
            label={t("settings:bills.signatureLines")}
            hint={t("settings:bills.signatureLinesHint")}
            {...register("billSignatureLines")}
          />
          <Checkbox
            label={t("settings:bills.showProfit")}
            hint={t("settings:bills.showProfitHint")}
            {...register("showSaleProfit")}
          />
          <fieldset className="flex flex-col gap-2">
            <legend className="text-body text-neutral-700">{t("settings:bills.costHint")}</legend>
            <p className="text-caption text-neutral-500">{t("settings:bills.costHintHint")}</p>
            <div className="flex flex-wrap gap-x-6 gap-y-2 ps-1">
              <Checkbox label={t("settings:bills.costHintSale")} {...register("costHintOnSale")} />
              <Checkbox label={t("settings:bills.costHintPos")} {...register("costHintOnPos")} />
            </div>
          </fieldset>
          <div className="flex justify-end">
            <Button type="submit" disabled={!isDirty} isLoading={save.isPending}>
              <Save className="h-4 w-4" aria-hidden="true" />
              {t("settings:bills.save")}
            </Button>
          </div>
        </form>

        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-caption font-medium text-neutral-600">{t("settings:bills.preview")}</p>
            <ToggleGroup
              label={t("settings:bills.paper")}
              value={paper}
              onChange={setPaper}
              options={[
                { value: "58", label: t("settings:bills.paper58") },
                { value: "80", label: t("settings:bills.paper80") },
                { value: "a4", label: t("settings:bills.paperA4") },
              ]}
            />
          </div>
          {/* The real bill components, fed the unsaved settings; on screen only, never printed from here. */}
          <div className="max-h-[42rem] overflow-auto rounded-lg bg-neutral-100 p-4 print:hidden">
            <BillDesignPreview
              value={{
                header: draft.billHeader?.trim() || null,
                footer: draft.billFooter?.trim() || null,
                language: draft.billLanguage,
                showLogo: draft.billShowLogo,
                showBalance: draft.billShowBalance,
                showSaved: draft.billShowSaved ?? true,
                amountInWords: draft.billAmountInWords ?? true,
                signatureLines: draft.billSignatureLines ?? false,
              }}
            >
              <div className="mx-auto w-fit shadow-sm">
                {paper === "a4" ? (
                  <div className="w-[42rem]">
                    <InvoiceView bill={bill} preview />
                  </div>
                ) : (
                  <ReceiptView bill={bill} printerType="thermal" widthMm={Number(paper)} preview />
                )}
              </div>
            </BillDesignPreview>
          </div>
        </div>
      </div>
    </Card>
  );
}
