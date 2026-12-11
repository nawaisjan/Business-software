import * as React from "react";
import { useTranslation } from "react-i18next";
import { Globe, type LucideIcon } from "lucide-react";
import { Button, Input, cn } from "@business-suite/ui";
import type { Language } from "@business-suite/types";
import { LANGUAGE_OPTIONS, BUSINESS_TYPE_OPTIONS, type OnboardingBusinessType } from "../../lib/options";
import { NewPinField, useNewPin } from "../../components/NewPinField";
import type { OnboardingAnswers } from "./onboarding-state";

/** One step: heading, one line of help, the question, and Back/Continue. A form, so Enter continues. */
export function StepFrame({
  title,
  hint,
  onSubmit,
  onBack,
  submitLabel,
  isSubmitting,
  footer,
  children,
}: {
  title: string;
  hint?: string;
  /** Without it there is no submit button (the step finishes by itself). */
  onSubmit?: () => void;
  onBack?: () => void;
  submitLabel?: string;
  isSubmitting?: boolean;
  /** A line under the buttons ("Already have a shop online? Connect"). */
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { t } = useTranslation("onboarding");
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.();
      }}
      className="flex flex-col gap-8"
    >
      <div className="flex flex-col gap-2">
        <h1 className="text-display text-neutral-900">{title}</h1>
        {hint && <p className="text-body text-neutral-500">{hint}</p>}
      </div>
      {children}
      <div className="flex items-center justify-between gap-3">
        {onBack ? (
          <Button type="button" variant="ghost" onClick={onBack} disabled={isSubmitting}>
            {t("back")}
          </Button>
        ) : (
          <span />
        )}
        {onSubmit && (
          <Button type="submit" size="lg" isLoading={isSubmitting}>
            {submitLabel ?? t("continue")}
          </Button>
        )}
      </div>
      {footer}
    </form>
  );
}

/** A radio option shown as a card: native radio (arrow keys, screen readers) under the styling. */
export function ChoiceCard({
  name,
  checked,
  onSelect,
  icon: Icon,
  label,
  hint,
}: {
  name: string;
  checked: boolean;
  onSelect: () => void;
  icon?: LucideIcon;
  label: string;
  hint?: string;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-center gap-3 rounded-lg border bg-white px-4 py-3 transition-colors",
        "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent-500",
        checked ? "border-accent-500 bg-accent-50" : "border-neutral-200 hover:border-neutral-300",
      )}
    >
      <input type="radio" name={name} checked={checked} onChange={onSelect} className="sr-only" />
      {Icon && <Icon className={cn("h-6 w-6 shrink-0", checked ? "text-accent-600" : "text-neutral-500")} aria-hidden="true" />}
      <span className="flex min-w-0 flex-col">
        <span className="text-body font-medium text-neutral-900">{label}</span>
        {hint && <span className="text-caption text-neutral-500">{hint}</span>}
      </span>
    </label>
  );
}

interface StepProps {
  answers: OnboardingAnswers;
  update: (patch: Partial<OnboardingAnswers>) => void;
  onNext: () => void;
  onBack: () => void;
}

/** Screen 1: the shop's name and kind, and the owner's name. */
export function ShopStep({
  answers,
  update,
  onNext,
  onBack,
  onConnect,
}: Omit<StepProps, "onBack"> & {
  /** Web sign-up: back to the login and password. */
  onBack?: () => void;
  /** Desktop: join a shop that is already online instead. */
  onConnect?: () => void;
}) {
  const { t } = useTranslation("onboarding");
  const [showErrors, setShowErrors] = React.useState(false);
  const nameError = showErrors && !answers.businessName.trim() ? t("shop.nameRequired") : undefined;
  const typeError = showErrors && !answers.businessType ? t("businessTypeRequired") : undefined;
  const ownerError = showErrors && !answers.ownerName.trim() ? t("owner.nameRequired") : undefined;
  const complete = answers.businessName.trim() && answers.businessType && answers.ownerName.trim();

  return (
    <StepFrame
      title={t("shop.title")}
      hint={t("shop.hint")}
      onBack={onBack}
      onSubmit={() => (complete ? onNext() : setShowErrors(true))}
      footer={
        onConnect && (
          <p className="text-body text-neutral-600">
            {t("join.haveOnline")}{" "}
            <button type="button" className="font-medium text-accent-700 hover:underline" onClick={onConnect}>
              {t("join.connect")}
            </button>
          </p>
        )
      }
    >
      <Input
        label={t("businessNameLabel")}
        required
        autoFocus
        maxLength={80}
        value={answers.businessName}
        onChange={(e) => update({ businessName: e.target.value })}
        placeholder={t("businessNamePlaceholder")}
        error={nameError}
      />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-body font-medium text-neutral-800">{t("businessTypeLabel")}</legend>
        <div className="grid grid-cols-2 gap-3">
          {BUSINESS_TYPE_OPTIONS.map((opt) => (
            <ChoiceCard
              key={opt.value}
              name="businessType"
              checked={answers.businessType === opt.value}
              onSelect={() => update({ businessType: opt.value as OnboardingBusinessType })}
              icon={opt.icon}
              label={t(`businessType.${opt.value}`)}
              hint={t(`businessTypeHint.${opt.value}`)}
            />
          ))}
        </div>
        {typeError && (
          <p role="alert" className="text-caption text-danger-600">
            {typeError}
          </p>
        )}
      </fieldset>
      <Input
        label={t("owner.name")}
        required
        maxLength={60}
        value={answers.ownerName}
        onChange={(e) => update({ ownerName: e.target.value })}
        placeholder={t("owner.namePlaceholder")}
        error={ownerError}
      />
    </StepFrame>
  );
}

/** Screen 2: the owner's PIN, typed twice. The shop is created when the second one matches. */
export function PinStep({
  onBack,
  onCreate,
  isCreating,
  error,
}: {
  onBack: () => void;
  onCreate: (pin: string) => void;
  isCreating: boolean;
  error: string | null;
}) {
  const { t } = useTranslation(["onboarding", "auth"]);
  const pinState = useNewPin();
  const submit = () => {
    const pin = pinState.advance();
    if (pin) onCreate(pin);
  };
  return (
    <StepFrame
      title={t("owner.title")}
      hint={t("owner.hint")}
      onBack={onBack}
      onSubmit={submit}
      submitLabel={pinState.confirming ? t("owner.create") : t("continue")}
      isSubmitting={isCreating}
    >
      <NewPinField state={pinState} autoFocus disabled={isCreating} />
      {error && (
        <p role="alert" className="text-center text-caption text-danger-600">
          {error}
        </p>
      )}
    </StepFrame>
  );
}

/** The corner switch: changes the whole setup's language at once (and its direction, for Urdu and Pashto). */
export function LanguageSwitch({ value, onChange }: { value: Language; onChange: (language: Language) => void }) {
  const { t } = useTranslation("onboarding");
  return (
    <label className="relative inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white ps-3 pe-2 text-caption text-neutral-700 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent-500">
      <Globe className="h-4 w-4 text-neutral-500" aria-hidden="true" />
      <span className="sr-only">{t("language")}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as Language)}
        className="h-9 cursor-pointer appearance-none bg-transparent pe-1 font-medium focus:outline-none max-md:text-[16px]"
      >
        {LANGUAGE_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
