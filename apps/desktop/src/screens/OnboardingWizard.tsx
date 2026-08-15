import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Store, Warehouse, Wrench, MoreHorizontal, Users, Receipt, type LucideIcon } from "lucide-react";
import { Button, Input, cn } from "@business-suite/ui";
import type { CompleteOnboardingInput } from "@business-suite/core";
import type { Language, BusinessType } from "@business-suite/types";

const LANGUAGE_OPTIONS: { value: Language; label: string }[] = [
  { value: "ur", label: "اردو (Urdu)" },
  { value: "ur-roman", label: "Roman Urdu" },
  { value: "en", label: "English" },
  { value: "ps", label: "پښتو (Pashto)" },
];

const BUSINESS_TYPE_OPTIONS: { value: BusinessType; label: string; icon: LucideIcon }[] = [
  { value: "retail", label: "Retail", icon: Store },
  { value: "wholesale", label: "Wholesale", icon: Warehouse },
  { value: "service", label: "Service", icon: Wrench },
  { value: "other", label: "Other", icon: MoreHorizontal },
];

function StepShell({
  title,
  children,
  onNext,
  onBack,
  nextDisabled,
  nextLabel = "Next",
}: {
  title: string;
  children: React.ReactNode;
  onNext?: () => void;
  onBack?: () => void;
  nextDisabled?: boolean;
  nextLabel?: string;
}) {
  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <h1 className="text-display text-neutral-900">{title}</h1>
      {children}
      <div className="flex justify-between">
        {onBack ? (
          <Button variant="outline" onClick={onBack}>
            Back
          </Button>
        ) : (
          <span />
        )}
        {onNext && (
          <Button onClick={onNext} disabled={nextDisabled}>
            {nextLabel}
          </Button>
        )}
      </div>
    </div>
  );
}

export function OnboardingWizard() {
  const [step, setStep] = React.useState(0);
  const [language, setLanguage] = React.useState<Language | null>(null);
  const [businessName, setBusinessName] = React.useState("");
  const [businessType, setBusinessType] = React.useState<BusinessType | null>(null);

  const navigate = useNavigate();
  const queryClient = useQueryClient();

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
        <StepShell title="Choose your language" onNext={() => setStep(1)} nextDisabled={!language}>
          <div className="flex flex-col gap-2">
            {LANGUAGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setLanguage(opt.value)}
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
          title="What's your business called?"
          onBack={() => setStep(0)}
          onNext={() => setStep(2)}
          nextDisabled={!businessName.trim()}
        >
          <Input
            label="Business Name"
            required
            autoFocus
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            placeholder="e.g. Al-Karam Crockery"
          />
        </StepShell>
      )}

      {step === 2 && (
        <StepShell
          title="What kind of business is it?"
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
                <span className="text-body">{opt.label}</span>
              </button>
            ))}
          </div>
        </StepShell>
      )}

      {step === 3 && (
        <StepShell title={`You're all set, ${businessName}!`} onBack={() => setStep(2)}>
          <p className="text-body text-neutral-500">What would you like to do first?</p>
          <div className="flex flex-col gap-3">
            <Button size="lg" onClick={() => finish("/parties")} isLoading={mutation.isPending}>
              <Users className="h-5 w-5" aria-hidden="true" />
              Add my first customer
            </Button>
            <Button size="lg" variant="outline" onClick={() => finish("/sales")} isLoading={mutation.isPending}>
              <Receipt className="h-5 w-5" aria-hidden="true" />
              Make my first sale
            </Button>
          </div>
        </StepShell>
      )}
    </div>
  );
}
