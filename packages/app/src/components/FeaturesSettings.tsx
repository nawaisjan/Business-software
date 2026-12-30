import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CalendarClock, FlaskConical, type LucideIcon } from "lucide-react";
import { Card, CardHeader, CardTitle, ConfirmDialog, SkeletonList, Switch, useToast } from "@business-suite/ui";
import { BUSINESS_PRESETS, type ShopFeature, type UpdateStockSettingsInput } from "@business-suite/core/client";
import { QueryView } from "./QueryStates";
import { useErrorToast } from "../lib/use-error-toast";

/**
 * Settings → Features (plans/research/shop-types.md): one row per built feature, grouped; a switch
 * saves at once and every till follows at its next sync. Turning one off only hides it: its data
 * and old bills stay. A later step adds its feature here (and to SHOP_FEATURES in core).
 */
const GROUPS: { id: "stock" | "items"; features: { id: ShopFeature; icon: LucideIcon }[] }[] = [
  { id: "stock", features: [{ id: "trackBatches", icon: CalendarClock }] },
  { id: "items", features: [{ id: "trackFormula", icon: FlaskConical }] },
];

/** How each switch is saved. */
const SAVE: Record<ShopFeature, (on: boolean) => UpdateStockSettingsInput> = {
  trackBatches: (on) => ({ trackBatches: on }),
  trackFormula: (on) => ({ trackFormula: on }),
};

export function FeaturesSection() {
  const { t } = useTranslation(["settings", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const query = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  const [turningOff, setTurningOff] = React.useState<ShopFeature | null>(null);
  const save = useMutation({
    mutationFn: ({ feature, on }: { feature: ShopFeature; on: boolean }) => window.api.updateStockSettings(SAVE[feature](on)),
    onSuccess: (_, { feature, on }) => {
      void queryClient.invalidateQueries({ queryKey: ["onboarding-status"] });
      // What the item form, Stock in / out and the till ask for changes with the switch.
      void queryClient.invalidateQueries({ queryKey: ["items"] });
      toast.success(t(`settings:features.${feature}.${on ? "on" : "off"}`));
      setTurningOff(null);
    },
    onError: (e) => {
      setTurningOff(null);
      showError(e);
    },
  });
  const set = (feature: ShopFeature, on: boolean) => save.mutate({ feature, on });

  return (
    <QueryView query={query} loading={<SkeletonList rows={2} />}>
      {(status) => {
        const business = status?.business;
        if (!business) return null;
        const suggested = BUSINESS_PRESETS[business.businessType].features;
        return (
          <>
            <p className="text-body text-neutral-600">{t("settings:features.intro")}</p>
            {GROUPS.map((group) => (
              <Card key={group.id} className="flex flex-col gap-1">
                <CardHeader>
                  <CardTitle>{t(`settings:features.groups.${group.id}`)}</CardTitle>
                </CardHeader>
                <ul className="flex flex-col divide-y divide-neutral-100">
                  {group.features.map(({ id, icon: Icon }) => {
                    const on = business[id];
                    return (
                      <li key={id} className="flex items-start gap-3 py-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-50 text-accent-700">
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="flex flex-wrap items-center gap-2">
                            <span id={`feature-${id}`} className="text-body font-medium text-neutral-900">
                              {t(`settings:features.${id}.name`)}
                            </span>
                            {suggested.includes(id) && (
                              <span className="rounded-full bg-success-50 px-2 py-0.5 text-micro font-medium text-success-800">
                                {t("settings:features.goodForYou")}
                              </span>
                            )}
                          </span>
                          <span id={`feature-${id}-hint`} className="text-caption text-neutral-500">
                            {t(`settings:features.${id}.hint`)}
                          </span>
                        </span>
                        <Switch
                          checked={on}
                          disabled={save.isPending}
                          aria-labelledby={`feature-${id}`}
                          aria-describedby={`feature-${id}-hint`}
                          onChange={(next) => (next ? set(id, true) : setTurningOff(id))}
                        />
                      </li>
                    );
                  })}
                </ul>
              </Card>
            ))}
            <ConfirmDialog
              open={turningOff !== null}
              onOpenChange={(o) => !o && setTurningOff(null)}
              title={turningOff ? t(`settings:features.${turningOff}.offTitle`) : ""}
              description={turningOff ? t(`settings:features.${turningOff}.offHint`) : undefined}
              confirmLabel={t("settings:features.turnOff")}
              cancelLabel={t("common:cancel")}
              tone="default"
              isLoading={save.isPending}
              onConfirm={() => turningOff && set(turningOff, false)}
            />
          </>
        );
      }}
    </QueryView>
  );
}
