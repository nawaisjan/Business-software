import { useTranslation } from "react-i18next";
import { Check, Lock } from "lucide-react";
import { cn } from "@business-suite/ui";
import { formatMoney, now, toPaisa } from "@business-suite/types";
import { BUSINESS_PRESETS } from "@business-suite/core/client";
import { formatDateLabel } from "../../lib/date-range";
import { ONBOARDING_STEPS, type OnboardingAnswers } from "./onboarding-state";
import { useHost } from "../../lib/host";

/**
 * The start side of onboarding: where you are in the setup, and a live preview of the bill
 * your answers produce: the shop name shows on it as it's typed. `joining`: this computer is
 * joining a shop that is already online (its data is kept online too).
 */
export function OnboardingBrandPanel({
  step,
  answers,
  joining,
}: {
  step: number;
  answers: OnboardingAnswers;
  joining?: boolean;
}) {
  const { t } = useTranslation("onboarding");
  const { kind } = useHost();
  return (
    <aside className="hidden flex-col gap-10 overflow-y-auto bg-sidebar px-10 py-10 text-white lg:flex">
      <div>
        <p className="text-headline font-semibold">Business Suite</p>
        <p className="mt-1 text-body text-sidebar-muted">{t("brand.tagline")}</p>
      </div>

      <ol className="flex flex-col gap-1">
        {ONBOARDING_STEPS.map((key, index) => {
          const done = index < step;
          const current = index === step;
          return (
            <li
              key={key}
              aria-current={current ? "step" : undefined}
              className={cn("flex items-center gap-3 rounded-lg px-2 py-1.5", current && "bg-sidebar-active")}
            >
              <span
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-caption font-semibold",
                  done
                    ? "bg-white text-accent-600"
                    : current
                      ? "bg-white text-accent-700"
                      : "border border-white/40 text-white/70",
                )}
              >
                {done ? <Check className="h-4 w-4" aria-hidden="true" /> : index + 1}
              </span>
              <span className={cn("text-body", current ? "font-semibold" : done ? "text-white" : "text-white/70")}>
                {t(`steps.${key}`)}
              </span>
            </li>
          );
        })}
      </ol>

      <figure className="mt-auto flex flex-col gap-3">
        <figcaption className="text-caption text-sidebar-muted">{t("preview.label")}</figcaption>
        <ReceiptPreview answers={answers} />
      </figure>

      <p className="flex items-center gap-2 text-caption text-sidebar-muted">
        <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
        {kind === "web" ? t("brand.privacyWeb") : joining ? t("brand.privacyJoining") : t("brand.privacy")}
      </p>
    </aside>
  );
}

/** A thermal-receipt mock (80 mm roll proportions), filled from the answers so far. */
function ReceiptPreview({ answers }: { answers: OnboardingAnswers }) {
  const { t } = useTranslation(["onboarding", "bill"]);
  const lines = BUSINESS_PRESETS[answers.businessType ?? "general_store"].sampleLines;
  const total = lines.reduce((sum, l) => sum + toPaisa(l.price), 0);

  return (
    <div aria-hidden="true" className="w-64 rounded-sm bg-white px-4 py-4 font-mono text-micro text-neutral-800 shadow-overlay">
      <div className="flex flex-col items-center gap-0.5 text-center">
        <p dir="auto" className={cn("text-caption font-semibold", !answers.businessName.trim() && "text-neutral-400")}>
          {answers.businessName.trim() || t("onboarding:preview.shopName")}
        </p>
        <p dir="auto" className="text-neutral-500">
          {t("onboarding:preview.invoice")}
        </p>
        <p dir="auto" className="text-neutral-500">
          {formatDateLabel(now())}
        </p>
      </div>
      <div className="my-2 border-t border-dashed border-neutral-300" />
      {lines.map((line) => (
        <div key={line.name} className="flex justify-between gap-2">
          <span dir="auto" className="truncate">
            1 {line.unit} · {line.name}
          </span>
          <span className="shrink-0 tabular-nums">{formatMoney(toPaisa(line.price))}</span>
        </div>
      ))}
      <div className="my-2 border-t border-dashed border-neutral-300" />
      <div className="flex justify-between font-semibold">
        <span>{t("onboarding:preview.total")}</span>
        <span className="tabular-nums">{formatMoney(total)}</span>
      </div>
      <p dir="auto" className="mt-2 text-center text-neutral-500">
        {t("onboarding:preview.thanks")}
      </p>
    </div>
  );
}
