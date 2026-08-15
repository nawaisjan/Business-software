import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Users, Receipt } from "lucide-react";
import { Button, Input, cn } from "@business-suite/ui";
import type { CompleteOnboardingInput } from "@business-suite/core";
import type { Language, BusinessType } from "@business-suite/types";
import { LANGUAGE_OPTIONS, BUSINESS_TYPE_OPTIONS } from "../lib/options";
import { applyDocumentDirection } from "../lib/i18n";

function StepShell({
  title,
  children,
  onNext,
  onBack,
  nextDisabled,
  nextLabel,
}: {
  title: string;
  children: React.ReactNode;
  onNext?: () => void;
  onBack?: () => void;
  nextDisabled?: boolean;
  nextLabel?: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <h1 className="text-display text-neutral-900">{title}</h1>
      {children}
      <div className="flex justify-between">
        {onBack ? (
          <Button variant="outline" onClick={onBack}>
            {t("back")}
          </Button>
        ) : (
          <span />
        )}
        {onNext && (
          <Button onClick={onNext} disabled={nextDisabled}>
            {nextLabel ?? t("next")}
          </Button>
        )}
      </div>
    </div>
  );
}

export function OnboardingWizard() {
  const { t, i18n } = useTranslation("onboarding");
  const [step, setStep] = React.useState(0);
  const [language, setLanguage] = React.useState<Language | null>(null);
  const [businessName, setBusinessName] = React.useState("");
  const [businessType, setBusinessType] = React.useState<BusinessType | null>(null);

  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // The wizard's own remaining steps switch language immediately, not just the
  // eventually-saved business record — a non-tech first-run user should never see
  // English again once they've picked their language on step 0.
  function selectLanguage(value: Language) {
    setLanguage(value);
    i18n.changeLanguage(value);
    applyDocumentDirection(value);
  }

  const mutation = useMutation({
    mutationFn: (input: CompleteOnboardingInput) => window.api.completeOnboarding(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["onboarding-status"] });
    },
  });

  function finish(destination: "/parties" | "/sales") {
    if (!language || !businessType || !businessName.trim()) return;
    mutation.mutate(
      { language, businessName: businessName.trim(), businessType },
      { onSuccess: () => navigate(destination) },
    );
  }

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-neutral-50 p-6">
      {step === 0 && (
        <StepShell title={t("chooseLanguage")} onNext={() => setStep(1)} nextDisabled={!language}>
          <div className="flex flex-col gap-2">
            {LANGUAGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => selectLanguage(opt.value)}
                className={cn(
                  "rounded border px-4 py-3 text-start text-body",
                  language === opt.value
                    ? "border-accent-500 bg-accent-50 text-accent-700"
                    : "border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-50",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </StepShell>
      )}

      {step === 1 && (
        <StepShell
          title={t("businessNameQuestion")}
          onBack={() => setStep(0)}
          onNext={() => setStep(2)}
          nextDisabled={!businessName.trim()}
        >
          <Input
            label={t("businessNameLabel")}
            required
            autoFocus
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            placeholder={t("businessNamePlaceholder")}
          />
        </StepShell>
      )}

      {step === 2 && (
        <StepShell
          title={t("businessTypeQuestion")}
          onBack={() => setStep(1)}
          onNext={() => setStep(3)}
          nextDisabled={!businessType}
        >
          <div className="grid grid-cols-2 gap-3">
            {BUSINESS_TYPE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setBusinessType(opt.value)}
                className={cn(
                  "flex flex-col items-center gap-2 rounded border p-4",
                  businessType === opt.value
                    ? "border-accent-500 bg-accent-50 text-accent-700"
                    : "border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-50",
                )}
              >
                <opt.icon className="h-8 w-8" aria-hidden="true" />
                <span className="text-body">{t(`businessType.${opt.value}`)}</span>
              </button>
            ))}
          </div>
        </StepShell>
      )}

      {step === 3 && (
        <StepShell title={t("allSet", { businessName })} onBack={() => setStep(2)}>
          <p className="text-body text-neutral-500">{t("whatFirst")}</p>
          <div className="flex flex-col gap-3">
            <Button size="lg" onClick={() => finish("/parties")} isLoading={mutation.isPending}>
              <Users className="h-5 w-5" aria-hidden="true" />
              {t("addFirstCustomer")}
            </Button>
            <Button size="lg" variant="outline" onClick={() => finish("/sales")} isLoading={mutation.isPending}>
              <Receipt className="h-5 w-5" aria-hidden="true" />
              {t("makeFirstSale")}
            </Button>
          </div>
        </StepShell>
      )}
    </div>
  );
}
