import * as React from "react";
import type { Language } from "@business-suite/types";
import type { OnboardingBusinessType } from "../../lib/options";

/** Two screens (plans/research/onboarding.md "Shorter setup"): the shop, then the owner's PIN. Everything else is asked on Home. */
export const ONBOARDING_STEPS = ["shop", "pin"] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/** Everything the owner has answered so far. The PIN is deliberately not part of it. */
export interface OnboardingAnswers {
  /** Null until picked in the corner switch: the app's current language is used. */
  language: Language | null;
  businessName: string;
  businessType: OnboardingBusinessType | null;
  /** Shop type "Other": what the shop sells. */
  businessTypeOther?: string;
  ownerName: string;
  /** Web sign-up: the mobile number or email typed before setup (never the password). */
  signUpLogin?: string;
  /** Web sign-up from our team's link: its token. */
  invite?: string;
}

interface Progress {
  step: number;
  answers: OnboardingAnswers;
}

const STORAGE_KEY = "business-suite.onboarding.v2";
const EMPTY: Progress = { step: 0, answers: { language: null, businessName: "", businessType: null, ownerName: "" } };

function load(): Progress {
  localStorage.removeItem("business-suite.onboarding.v1"); // the old five-step setup's progress (could hold a logo)
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Progress | null;
    if (saved && typeof saved.step === "number" && saved.answers) {
      return {
        step: Math.min(Math.max(saved.step, 0), ONBOARDING_STEPS.length - 1),
        answers: { ...EMPTY.answers, ...saved.answers },
      };
    }
  } catch {
    // Unreadable progress: start over rather than fail.
  }
  return EMPTY;
}

/**
 * Web sign-up: keeps the login (and what our team's link already told us) with the setup answers, so
 * a page refreshed mid-setup reopens "Create your shop" with it filled in. The password is never
 * stored; it's typed again.
 */
export function rememberSignUp(known: Pick<Partial<OnboardingAnswers>, "signUpLogin" | "invite" | "businessName" | "ownerName">) {
  const progress = load();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...progress, answers: { ...progress.answers, ...known } }));
  } catch {
    // Storage unavailable: a refresh just starts from an empty form.
  }
}

/** The login (and link) of a web sign-up that was started, if any. */
export const savedSignUp = (): Pick<OnboardingAnswers, "signUpLogin" | "invite"> => load().answers;

/**
 * Onboarding progress that survives closing the app (or refreshing the page) mid-way. Kept in
 * this device's local storage because no shop exists yet to save it in.
 */
export function useOnboardingProgress() {
  const [progress, setProgress] = React.useState(load);
  const finished = React.useRef(false);

  React.useEffect(() => {
    if (finished.current) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch {
      // Storage unavailable: onboarding still works, it just won't resume.
    }
  }, [progress]);

  const setStep = (step: number) => setProgress((p) => ({ ...p, step }));
  const update = (patch: Partial<OnboardingAnswers>) => setProgress((p) => ({ ...p, answers: { ...p.answers, ...patch } }));
  /** Once the shop exists: forget the saved progress and stop saving it. */
  const finish = () => {
    finished.current = true;
    localStorage.removeItem(STORAGE_KEY);
  };

  return { step: progress.step, answers: progress.answers, setStep, update, finish };
}
