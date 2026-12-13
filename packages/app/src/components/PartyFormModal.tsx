import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { Button, Checkbox, Input, Modal, Select, cn, useToast } from "@business-suite/ui";
import { toRupees } from "@business-suite/types";
import { createPartySchema, type CreatePartyInput } from "@business-suite/core/client";
import type { Party } from "@business-suite/db";
import type { PartyType } from "@business-suite/types";
import { numberField } from "../lib/form-number";
import { invalidateBusinessData } from "../lib/invalidate";
import { useErrorToast } from "../lib/use-error-toast";
import { ProvinceSelect } from "./ProvinceSelect";

const NEW_PARTY: CreatePartyInput = {
  name: "",
  type: "customer",
  openingBalance: 0,
  remindersOff: false,
};
const AREA_LIST_ID = "party-areas";

/** The saved party as form values (rupees; blanks for unset details). */
function toFormValues(party: Party): CreatePartyInput {
  return {
    name: party.name,
    phone: party.phone ?? "",
    address: party.address ?? "",
    taxId: party.taxId ?? "",
    strn: party.strn ?? "",
    province: party.province,
    advanceTax: party.advanceTax,
    type: party.type,
    openingBalance: 0,
    creditLimit: party.creditLimit != null ? toRupees(party.creditLimit) : undefined,
    creditDays: party.creditDays ?? undefined,
    area: party.area ?? "",
    remindersOff: party.remindersOff,
  };
}

/**
 * Add a customer/supplier, or edit one (`party` given). The opening balance is set once when
 * adding; the type can change later (it only labels the party). The khata itself is never
 * edited here.
 */
export function PartyFormModal({
  open,
  party,
  onOpenChange,
  onSaved,
  newType = "customer",
  defaultName,
}: {
  open: boolean;
  party?: Party | null;
  /** What a new party starts as (the Customers or Suppliers page it was added from). */
  newType?: PartyType;
  /** A new party's name, already typed elsewhere (e.g. the customer search on the POS). */
  defaultName?: string;
  onOpenChange: (open: boolean) => void;
  onSaved?: (party: Party) => void;
}) {
  const { t } = useTranslation(["parties", "common"]);
  const toast = useToast();
  const showError = useErrorToast();
  const queryClient = useQueryClient();
  const editing = !!party;
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors },
  } = useForm<CreatePartyInput>({
    resolver: zodResolver(createPartySchema),
    defaultValues: NEW_PARTY,
  });

  // Phones: a new party is a name and a phone number (khata apps); the rest waits under "More details".
  const [moreOpened, setMoreOpened] = React.useState(false);
  const moreShown = moreOpened || editing || Object.keys(errors).some((field) => field !== "name" && field !== "phone");

  React.useEffect(() => {
    if (open) reset(party ? toFormValues(party) : { ...NEW_PARTY, type: newType, name: defaultName ?? "" });
    setMoreOpened(false);
  }, [open, party, reset, newType, defaultName]);
  const { data: areas = [] } = useQuery({
    queryKey: ["parties", "areas"],
    queryFn: () => window.api.listPartyAreas(),
    enabled: open,
  });
  // Tax fields only for a shop that uses them (Settings → Sales tax).
  const { data: status } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
    enabled: open,
  });

  const mutation = useMutation({
    mutationFn: ({ openingBalance, ...details }: CreatePartyInput) =>
      party ? window.api.updateParty({ partyId: party.id, ...details }) : window.api.createParty({ openingBalance, ...details }),
    onSuccess: (saved) => {
      // An opening balance counts toward the khata totals, Home and reports; a new limit changes warnings.
      invalidateBusinessData(queryClient);
      toast.success(
        editing
          ? t("parties:toast.partyUpdated", { name: saved.name })
          : t(`parties:toast.${saved.type}Added`, { name: saved.name }),
      );
      onOpenChange(false);
      onSaved?.(saved);
    },
    onError: (e) => showError(e),
  });
  const submit = handleSubmit((values) => mutation.mutate(values));
  // Credit terms and reminders are about money they owe us: customers, and parties on both sides.
  const sellsToThem = watch("type") !== "supplier";
  const salesTax = status?.business.salesTaxEnabled ?? false;
  const advanceTaxRate = status?.business.advanceTaxRate ?? 0;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? t("parties:editParty", { name: party.name }) : t("parties:addParty")}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} className="max-md:hidden">
            {t("common:cancel")}
          </Button>
          <Button onClick={submit} isLoading={mutation.isPending}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <Input label={t("parties:form.name")} required maxLength={80} {...register("name")} error={errors.name?.message} />
        <Input
          label={t("parties:form.phone")}
          type="tel"
          maxLength={30}
          {...register("phone")}
          error={errors.phone?.message}
          hint={t("parties:form.phoneHint")}
        />
        {!moreShown && (
          <button
            type="button"
            onClick={() => setMoreOpened(true)}
            className="flex items-center gap-1 self-start rounded-md py-1 text-body font-medium text-accent-700 md:hidden"
          >
            {t("parties:form.moreDetails")}
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        {/* Hidden, not removed: the fields keep their values and checks. */}
        <div className={cn("flex flex-col gap-4", !moreShown && "max-md:hidden")}>
          <Select
            label={t("parties:form.type")}
            required
            value={watch("type")}
            onValueChange={(value) => setValue("type", value as CreatePartyInput["type"])}
            options={[
              { value: "customer", label: t("parties:form.customer") },
              { value: "supplier", label: t("parties:form.supplier") },
              { value: "both", label: t("parties:form.both") },
            ]}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[2fr_1fr]">
            <Input label={t("parties:form.address")} maxLength={200} {...register("address")} error={errors.address?.message} />
            <Input
              label={t("parties:form.area")}
              maxLength={60}
              list={AREA_LIST_ID}
              placeholder={t("parties:form.areaPlaceholder")}
              {...register("area")}
              error={errors.area?.message}
            />
            <datalist id={AREA_LIST_ID}>
              {areas.map((area) => (
                <option key={area} value={area} />
              ))}
            </datalist>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label={t("parties:form.taxId")}
              maxLength={20}
              inputMode="numeric"
              {...register("taxId")}
              error={errors.taxId?.message}
              hint={t("parties:form.taxIdHint")}
            />
            {salesTax && (
              <Input
                label={t("parties:form.strn")}
                maxLength={20}
                {...register("strn")}
                error={errors.strn?.message}
                hint={t(sellsToThem ? "parties:form.strnHint" : "parties:form.strnHintSupplier")}
              />
            )}
          </div>
          {salesTax && (
            <ProvinceSelect
              label={t("parties:form.province")}
              value={watch("province")}
              onChange={(v) => setValue("province", v, { shouldDirty: true })}
            />
          )}
          {!editing && (
            <Input
              label={t("parties:form.openingBalance")}
              type="number"
              step="0.01"
              {...register("openingBalance", numberField)}
              error={errors.openingBalance?.message}
              hint={t("parties:form.openingBalanceHint")}
            />
          )}
          {sellsToThem && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label={t("parties:form.creditLimit")}
                type="number"
                min={0}
                step="any"
                {...register("creditLimit", numberField)}
                error={errors.creditLimit?.message}
                hint={t("parties:form.creditLimitHint")}
              />
              <Input
                label={t("parties:form.creditDays")}
                type="number"
                min={0}
                max={365}
                step={1}
                {...register("creditDays", numberField)}
                error={errors.creditDays?.message}
                hint={t("parties:form.creditDaysHint")}
              />
            </div>
          )}
          {sellsToThem && (advanceTaxRate > 0 || watch("advanceTax")) && (
            <Checkbox
              label={t("parties:form.advanceTax", { rate: advanceTaxRate / 100 })}
              hint={t("parties:form.advanceTaxHint")}
              {...register("advanceTax")}
            />
          )}
          {sellsToThem && (
            <Checkbox
              label={t("parties:form.remindersOff")}
              hint={t("parties:form.remindersOffHint")}
              {...register("remindersOff")}
            />
          )}
        </div>
      </form>
    </Modal>
  );
}
