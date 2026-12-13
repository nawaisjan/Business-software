import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import { Pencil, Plus, Save } from "lucide-react";
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  Checkbox,
  ConfirmDialog,
  Input,
  Modal,
  Select,
  SkeletonList,
  useToast,
} from "@business-suite/ui";
import {
  fbrSaleTypeOf,
  saveTaxTypeSchema,
  updateTaxSettingsSchema,
  type SaveTaxTypeInput,
  type UpdateTaxSettingsInput,
} from "@business-suite/core/client";
import type { BusinessProfile } from "@business-suite/core";
import type { TaxType } from "@business-suite/db";
import { TAX_KINDS } from "@business-suite/types";
import { QueryView } from "./QueryStates";
import { ToggleGroup } from "./ToggleGroup";
import { numberField } from "../lib/form-number";
import { useErrorToast } from "../lib/use-error-toast";
import { ipcErrorMessage } from "../lib/errors";
import { taxTypeLabel } from "../lib/tax";
import { useReportUnsaved } from "../lib/unsaved-changes";
import { ProvinceSelect } from "./ProvinceSelect";
import { FbrListField } from "./FbrFields";
import { useFbrOn } from "../lib/fbr";

/** A rate field in percent (18, 0.5). */
const PercentInput = React.forwardRef<HTMLInputElement, React.ComponentProps<typeof Input>>((props, ref) => (
  <Input ref={ref} type="number" step="0.01" min={0} max={100} className="max-w-40" {...props} />
));
PercentInput.displayName = "PercentInput";

function settingsValues(business: BusinessProfile): UpdateTaxSettingsInput {
  return {
    salesTaxEnabled: business.salesTaxEnabled,
    pricesIncludeTax: business.pricesIncludeTax,
    strn: business.strn ?? "",
    province: business.province,
    furtherTaxPercent: business.furtherTaxRate / 100,
    advanceTaxPercent: business.advanceTaxRate / 100,
  };
}

/**
 * Settings → Sales tax (plans/research/sales-tax.md, fbr-integration.md): off by default; when on, how
 * prices work, the STRN, province, further tax and the shop's tax types (picked per item). Advance
 * income tax (236H) shows always: a shop can collect it without charging sales tax.
 */
export function TaxSettingsCard({ business }: { business: BusinessProfile }) {
  const { t } = useTranslation(["settings", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    control,
    formState: { errors, isDirty },
  } = useForm<UpdateTaxSettingsInput>({
    resolver: zodResolver(updateTaxSettingsSchema),
    values: settingsValues(business),
    resetOptions: { keepDirtyValues: true },
  });
  useReportUnsaved(isDirty);

  const save = useMutation({
    mutationFn: (input: UpdateTaxSettingsInput) => window.api.updateTaxSettings(input),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ["onboarding-status"] });
      void queryClient.invalidateQueries({ queryKey: ["tax-types"] });
      reset(settingsValues(updated));
      toast.success(t("settings:tax.saved"));
    },
    onError: (e) => showError(e),
  });

  const enabled = watch("salesTaxEnabled");
  const pricesIncludeTax = watch("pricesIncludeTax");

  return (
    <Card className="flex flex-col gap-4">
      <CardHeader>
        <CardTitle>{t("settings:tax.title")}</CardTitle>
      </CardHeader>
      <form className="flex max-w-xl flex-col gap-4" onSubmit={handleSubmit((values) => save.mutate(values))}>
        <Checkbox label={t("settings:tax.enabled")} hint={t("settings:tax.enabledHint")} {...register("salesTaxEnabled")} />
        {enabled && (
          <>
            <div className="flex flex-col gap-1.5">
              <span className="text-caption font-medium text-neutral-700">{t("settings:tax.prices")}</span>
              <ToggleGroup
                label={t("settings:tax.prices")}
                value={pricesIncludeTax ? "include" : "add"}
                onChange={(v) =>
                  setValue("pricesIncludeTax", v === "include", {
                    shouldDirty: true,
                  })
                }
                options={[
                  { value: "include", label: t("settings:tax.pricesInclude") },
                  { value: "add", label: t("settings:tax.pricesAdd") },
                ]}
              />
              <p className="text-caption text-neutral-500">
                {pricesIncludeTax ? t("settings:tax.pricesIncludeHint") : t("settings:tax.pricesAddHint")}
              </p>
            </div>
            <Input
              label={t("settings:tax.strn")}
              hint={t("settings:tax.strnHint")}
              maxLength={20}
              {...register("strn")}
              error={errors.strn?.message}
            />
            <Controller
              control={control}
              name="province"
              render={({ field }) => (
                <ProvinceSelect
                  label={t("settings:tax.province")}
                  hint={t("settings:tax.provinceHint")}
                  value={field.value}
                  onChange={field.onChange}
                />
              )}
            />
            <PercentInput
              label={t("settings:tax.furtherTax")}
              hint={t("settings:tax.furtherTaxHint")}
              {...register("furtherTaxPercent", numberField)}
              error={errors.furtherTaxPercent?.message}
            />
          </>
        )}
        <PercentInput
          label={t("settings:tax.advanceTax")}
          hint={t("settings:tax.advanceTaxHint")}
          {...register("advanceTaxPercent", numberField)}
          error={errors.advanceTaxPercent?.message}
        />
        <div className="flex justify-end">
          <Button type="submit" disabled={!isDirty} isLoading={save.isPending}>
            <Save className="h-4 w-4" aria-hidden="true" />
            {t("settings:tax.save")}
          </Button>
        </div>
      </form>
      {business.salesTaxEnabled && <TaxTypesList />}
    </Card>
  );
}

/** The shop's tax types: add, edit, make default, archive and restore. */
function TaxTypesList() {
  const { t } = useTranslation(["settings", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const query = useQuery({
    queryKey: ["tax-types"],
    queryFn: () => window.api.listTaxTypes(),
  });
  const [editing, setEditing] = React.useState<TaxType | "new" | null>(null);
  const [archiving, setArchiving] = React.useState<TaxType | null>(null);
  const [showArchived, setShowArchived] = React.useState(false);
  const { data: archivedTypes = [] } = useQuery({
    queryKey: ["tax-types", "archived"],
    queryFn: () => window.api.listTaxTypes({ archived: true }),
  });

  const archive = useMutation({
    mutationFn: (type: TaxType) => window.api.archiveTaxType(type.id),
    onSuccess: (type) => {
      void queryClient.invalidateQueries({ queryKey: ["tax-types"] });
      setArchiving(null);
      toast.success(t("settings:tax.archived", { name: type.name }));
    },
  });
  const restore = useMutation({
    mutationFn: (type: TaxType) => window.api.restoreTaxType(type.id),
    onSuccess: (type) => {
      void queryClient.invalidateQueries({ queryKey: ["tax-types"] });
      toast.success(t("settings:items.restoredToast", { name: type.name }));
    },
    onError: (e) => showError(e),
  });

  return (
    <div className="flex flex-col gap-2 border-t border-neutral-100 pt-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-body font-medium text-neutral-900">{t("settings:tax.types")}</h3>
          <p className="text-caption text-neutral-500">{t("settings:tax.typesHint")}</p>
        </div>
        <Button variant="outline" size="sm" className="shrink-0" onClick={() => setEditing("new")}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t("settings:tax.addType")}
        </Button>
      </div>
      <QueryView query={query} compact loading={<SkeletonList rows={3} />}>
        {(types) => (
          <div className="flex flex-col divide-y divide-neutral-100">
            {types.map((type) => (
              <div key={type.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-body font-medium text-neutral-900">{taxTypeLabel(t, type)}</span>
                    {type.isDefault && (
                      <span className="rounded-full bg-accent-50 px-2 py-0.5 text-caption text-accent-700">
                        {t("settings:tax.default")}
                      </span>
                    )}
                  </div>
                  <div className="text-caption text-neutral-500">{t(`settings:tax.kindHints.${type.kind}`)}</div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(type)}>
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    {t("common:edit")}
                  </Button>
                  {!type.isDefault && (
                    <Button variant="ghost" size="sm" onClick={() => setArchiving(type)}>
                      {t("settings:tax.archive")}
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {showArchived &&
              archivedTypes.map((type) => (
                <div key={type.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <span className="text-body text-neutral-400">{taxTypeLabel(t, type)}</span>
                    <span className="ms-2 rounded-full bg-neutral-100 px-2 py-0.5 text-caption text-neutral-500">
                      {t("settings:items.archived")}
                    </span>
                  </div>
                  <Button variant="ghost" size="sm" disabled={restore.isPending} onClick={() => restore.mutate(type)}>
                    {t("settings:items.restore")}
                  </Button>
                </div>
              ))}
          </div>
        )}
      </QueryView>
      {archivedTypes.length > 0 && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setShowArchived((v) => !v)}>
          {showArchived ? t("settings:items.hideArchived") : t("settings:items.showArchived", { count: archivedTypes.length })}
        </Button>
      )}
      <TaxTypeModal type={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={!!archiving}
        onOpenChange={(open) => {
          if (!open) {
            setArchiving(null);
            archive.reset();
          }
        }}
        title={t("settings:tax.archiveTitle", { name: archiving?.name ?? "" })}
        description={t("settings:tax.archiveBody")}
        confirmLabel={t("settings:tax.archive")}
        cancelLabel={t("common:cancelAction")}
        onConfirm={() => archiving && archive.mutate(archiving)}
        isLoading={archive.isPending}
        error={archive.error ? ipcErrorMessage(archive.error) : null}
      />
    </div>
  );
}

const NEW_TYPE: SaveTaxTypeInput = {
  name: "",
  ratePercent: 18,
  kind: "charged",
  isDefault: false,
};

function TaxTypeModal({ type, onClose }: { type: TaxType | "new" | null; onClose: () => void }) {
  const { t } = useTranslation(["settings", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const existing = type && type !== "new" ? type : null;
  const {
    register,
    control,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<SaveTaxTypeInput>({
    resolver: zodResolver(saveTaxTypeSchema),
    defaultValues: NEW_TYPE,
  });

  React.useEffect(() => {
    if (type) {
      reset(
        existing
          ? {
              id: existing.id,
              name: existing.name,
              ratePercent: existing.rate / 100,
              kind: existing.kind,
              isDefault: existing.isDefault,
              fbrSaleType: existing.fbrSaleType ?? "",
              fbrSroScheduleNo: existing.fbrSroScheduleNo ?? "",
              fbrSroItemSerialNo: existing.fbrSroItemSerialNo ?? "",
            }
          : NEW_TYPE,
      );
    }
  }, [type, existing, reset]);

  const save = useMutation({
    mutationFn: (input: SaveTaxTypeInput) => window.api.saveTaxType(input),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ["tax-types"] });
      toast.success(t("settings:tax.typeSaved", { name: saved.name }));
      onClose();
    },
    onError: (e) => showError(e),
  });

  const kind = watch("kind");
  const submit = handleSubmit((values) => save.mutate(values));
  const fbrOn = useFbrOn();
  // What FBR is told when the sale type is left blank, and whether FBR then needs the SRO details.
  const autoSaleType = fbrSaleTypeOf({
    saleType: null,
    taxKind: kind,
    taxRate: Math.round((Number(watch("ratePercent")) || 0) * 100),
  });
  const { needsSro } = fbrSaleTypeOf({
    saleType: watch("fbrSaleType"),
    taxKind: kind,
    taxRate: Math.round((Number(watch("ratePercent")) || 0) * 100),
  });

  return (
    <Modal
      open={!!type}
      onOpenChange={(o) => !o && onClose()}
      title={existing ? t("settings:tax.editType") : t("settings:tax.addType")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button isLoading={save.isPending} onClick={submit}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <Input label={t("settings:tax.name")} required maxLength={60} {...register("name")} error={errors.name?.message} />
        <Controller
          control={control}
          name="kind"
          render={({ field }) => (
            <Select
              label={t("settings:tax.kind")}
              required
              hint={t(`settings:tax.kindHints.${field.value}`)}
              value={field.value}
              onValueChange={(v) => {
                field.onChange(v);
                if (v === "exempt") setValue("ratePercent", 0);
              }}
              options={TAX_KINDS.map((k) => ({
                value: k,
                label: t(`settings:tax.kinds.${k}`),
              }))}
            />
          )}
        />
        {kind !== "exempt" && (
          <PercentInput
            label={t("settings:tax.rate")}
            required
            {...register("ratePercent", numberField)}
            error={errors.ratePercent?.message}
          />
        )}
        {!existing?.isDefault && (
          <Checkbox label={t("settings:tax.makeDefault")} hint={t("settings:tax.makeDefaultHint")} {...register("isDefault")} />
        )}
        {fbrOn && (
          <fieldset className="flex flex-col gap-4 border-t border-neutral-100 pt-4">
            <legend className="pb-2 text-body font-semibold text-neutral-900">{t("settings:tax.fbr.title")}</legend>
            <Controller
              control={control}
              name="fbrSaleType"
              render={({ field }) => (
                <FbrListField
                  list="saleTypes"
                  label={t("settings:tax.fbr.saleType")}
                  hint={t("settings:tax.fbr.saleTypeHint", { auto: autoSaleType.saleType })}
                  value={field.value ?? ""}
                  onChange={field.onChange}
                  error={errors.fbrSaleType?.message}
                />
              )}
            />
            {needsSro && <p className="text-caption text-neutral-600">{t("settings:tax.fbr.sroNeeded")}</p>}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label={t("settings:tax.fbr.sroSchedule")}
                placeholder="EIGHTH SCHEDULE Table 1"
                maxLength={60}
                {...register("fbrSroScheduleNo")}
                error={errors.fbrSroScheduleNo?.message}
              />
              <Input
                label={t("settings:tax.fbr.sroSerial")}
                placeholder="82"
                maxLength={60}
                {...register("fbrSroItemSerialNo")}
                error={errors.fbrSroItemSerialNo?.message}
              />
            </div>
          </fieldset>
        )}
      </form>
    </Modal>
  );
}
