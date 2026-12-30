import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button, Card, CardHeader, CardTitle, Checkbox, Modal, useToast } from "@business-suite/ui";
import { ONBOARDING_BUSINESS_TYPES } from "@business-suite/types";
import type { UpdateShopTypeInput } from "@business-suite/core/client";
import { ShopTypePicker } from "./ShopTypePicker";
import { BUSINESS_TYPE_OPTIONS, type OnboardingBusinessType } from "../lib/options";
import { useCan } from "../lib/use-can";
import { useErrorToast } from "../lib/use-error-toast";

/** Older shops may hold a type no longer offered ("retail", "service"): the picker starts empty for them. */
const offered = (type: string | undefined): OnboardingBusinessType | null =>
  (ONBOARDING_BUSINESS_TYPES as readonly string[]).includes(type ?? "") ? (type as OnboardingBusinessType) : null;

/**
 * Settings → Profile → Shop type (plans/research/shop-types.md). Changing it changes nothing else;
 * the owner may also add the type's usual categories and units (only names the shop doesn't have).
 */
export function ShopTypeCard() {
  const { t } = useTranslation(["settings", "onboarding", "common"]);
  const canManage = useCan("settings.manage");
  const { data: status } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  const [open, setOpen] = React.useState(false);
  const business = status?.business;
  if (!business || !canManage) return null;

  const Icon = BUSINESS_TYPE_OPTIONS.find((o) => o.value === business.businessType)?.icon;
  return (
    <Card className="flex flex-col gap-3">
      <CardHeader>
        <CardTitle>{t("settings:shopType.title")}</CardTitle>
      </CardHeader>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-body text-neutral-900">
          {Icon && <Icon className="h-5 w-5 text-accent-600" aria-hidden="true" />}
          {t(`onboarding:businessType.${business.businessType}`)}
          {business.businessTypeOther && <span className="text-neutral-500">({business.businessTypeOther})</span>}
        </span>
        <Button variant="secondary" onClick={() => setOpen(true)}>
          {t("settings:shopType.change")}
        </Button>
      </div>
      <p className="text-caption text-neutral-500">{t("settings:shopType.hint")}</p>
      {open && (
        <ShopTypeModal current={business.businessType} currentOther={business.businessTypeOther} onClose={() => setOpen(false)} />
      )}
    </Card>
  );
}

function ShopTypeModal({
  current,
  currentOther,
  onClose,
}: {
  current: string;
  currentOther: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(["settings", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const [type, setType] = React.useState(offered(current));
  const [other, setOther] = React.useState(currentOther ?? "");
  const [addUsualLists, setAddUsualLists] = React.useState(true);
  const save = useMutation({
    mutationFn: (input: UpdateShopTypeInput) => window.api.updateShopType(input),
    onSuccess: ({ added }) => {
      void queryClient.invalidateQueries({ queryKey: ["onboarding-status"] });
      if (added.categories.length || added.units.length) {
        // The item lists (categories, units) gained names.
        void queryClient.invalidateQueries({ queryKey: ["categories"] });
        void queryClient.invalidateQueries({ queryKey: ["units"] });
        toast.success(t("settings:shopType.savedWithLists", { count: added.categories.length + added.units.length }));
      } else toast.success(t("settings:shopType.saved"));
      onClose();
    },
    onError: (e) => showError(e),
  });
  return (
    <Modal
      open
      onOpenChange={(o) => !o && !save.isPending && onClose()}
      title={t("settings:shopType.modalTitle")}
      description={t("settings:shopType.modalHint")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            {t("common:cancel")}
          </Button>
          <Button
            disabled={!type}
            isLoading={save.isPending}
            onClick={() => type && save.mutate({ businessType: type, businessTypeOther: other, addUsualLists })}
          >
            {t("settings:shopType.save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <ShopTypePicker value={type} onChange={setType} other={other} onOtherChange={setOther} />
        <Checkbox
          label={t("settings:shopType.addUsualLists")}
          hint={t("settings:shopType.addUsualListsHint")}
          checked={addUsualLists}
          onChange={(e) => setAddUsualLists(e.target.checked)}
        />
      </div>
    </Modal>
  );
}
