import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { LANGUAGES, type Language } from "@business-suite/types";
import { applyDocumentDirection } from "../../lib/i18n";
import { ipcErrorMessage } from "../../lib/errors";
import { useSessionStore } from "../../lib/session-store";
import { useHost } from "../../lib/host";
import { OnboardingBrandPanel } from "./OnboardingBrandPanel";
import { ConnectShop } from "./ConnectShop";
import { ONBOARDING_STEPS, useOnboardingProgress } from "./onboarding-state";
import { LanguageSwitch, PinStep, ShopStep } from "./OnboardingSteps";

/**
 * First run (plans/research/onboarding.md "Shorter setup"): the shop and owner's name → the
 * owner's PIN → Home. The shop, its presets and the owner are created in one step at the PIN
 * (core completeOnboarding, one transaction). Shop details, the recovery code and first steps
 * are asked on Home. Answers are kept on this device, so closing the app mid-way resumes.
 */
export function OnboardingWizard() {
  const { t, i18n } = useTranslation("onboarding");
  const { step, answers, setStep, update, finish } = useOnboardingProgress();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const login = useSessionStore((s) => s.login);
  const { kind, account } = useHost();
  const [joining, setJoining] = React.useState(false);
  const appLanguage = (LANGUAGES as readonly string[]).includes(i18n.language) ? (i18n.language as Language) : "en";
  const language = answers.language ?? appLanguage;

  // A language picked in the corner applies at once (and when setup resumes), so a first-time
  // user never sees English again after choosing Urdu.
  React.useEffect(() => {
    if (!answers.language) return;
    void i18n.changeLanguage(answers.language);
    applyDocumentDirection(answers.language);
  }, [answers.language, i18n]);

  const createShop = useMutation({
    mutationFn: async (pin: string) => {
      const result = await window.api.completeOnboarding({
        language,
        businessName: answers.businessName.trim(),
        businessType: answers.businessType!,
        businessTypeOther: answers.businessTypeOther,
        owner: { name: answers.ownerName.trim(), pin },
      });
      // The main process only trusts a session started by a real PIN check.
      const user = await window.api.verifyUserPin({ userId: result.owner.id, pin });
      if (!user) throw new Error(t("owner.failed"));
      return { ...result, owner: user };
    },
    onSuccess: async (result) => {
      finish();
      // Log in first, while this wizard still shows: once the shop exists the app would show the
      // login screen for a moment, and that screen ends any open session (the new owner's too).
      await login(result.owner);
      navigate("/");
      queryClient.setQueryData(["onboarding-status"], result.context);
      void queryClient.invalidateQueries({ queryKey: ["users"] });
    },
  });

  const current = ONBOARDING_STEPS[step] ?? "shop";

  return (
    <div className="grid h-dvh w-screen bg-neutral-50 lg:grid-cols-[minmax(20rem,2fr)_3fr]">
      <OnboardingBrandPanel step={step} answers={answers} joining={joining} />
      <main className="flex flex-col overflow-y-auto">
        <div className="flex items-center justify-between gap-3 px-6 pt-6 md:px-8">
          <p className="text-caption text-neutral-500">
            {!joining && (
              <span className="lg:hidden">
                {t("stepOf", { current: step + 1, total: ONBOARDING_STEPS.length })} · {t(`steps.${current}`)}
              </span>
            )}
          </p>
          <LanguageSwitch value={language} onChange={(l) => update({ language: l })} />
        </div>
        <div className="m-auto w-full max-w-xl px-6 py-10 md:px-8">
          {/* One transition per step change; nothing else on the page moves. */}
          <div
            key={joining ? "join" : current}
            className="duration-300 animate-in fade-in slide-in-from-bottom-2 motion-reduce:animate-none"
          >
            {joining ? (
              <ConnectShop onBack={() => setJoining(false)} />
            ) : current === "shop" ? (
              <ShopStep
                answers={answers}
                update={update}
                onNext={() => setStep(1)}
                onBack={account?.status === "signingUp" ? account.cancelSignUp : undefined}
                onConnect={kind === "desktop" ? () => setJoining(true) : undefined}
              />
            ) : (
              <PinStep
                onBack={() => setStep(0)}
                onCreate={(pin) => createShop.mutate(pin)}
                isCreating={createShop.isPending}
                error={createShop.error ? `${t("owner.failed")}: ${ipcErrorMessage(createShop.error)}` : null}
              />
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
