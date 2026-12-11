import { Store, Pill, Shirt, Smartphone, Warehouse, MoreHorizontal, type LucideIcon } from "lucide-react";
import {
  BILL_LANGUAGES,
  type BillLanguage,
  type Language,
  type PrinterType,
  type ONBOARDING_BUSINESS_TYPES,
} from "@business-suite/types";

/** Shared between OnboardingWizard and Settings — same languages, same wording either place. */
export const LANGUAGE_OPTIONS: { value: Language; label: string }[] = [
  { value: "ur", label: "اردو (Urdu)" },
  { value: "ur-roman", label: "Roman Urdu" },
  { value: "en", label: "English" },
  { value: "ps", label: "پښتو (Pashto)" },
];

/** The languages a bill can print in (every bill word translated), labelled as above. */
export const BILL_LANGUAGE_OPTIONS = LANGUAGE_OPTIONS.filter((o): o is { value: BillLanguage; label: string } =>
  (BILL_LANGUAGES as readonly string[]).includes(o.value),
);

export type OnboardingBusinessType = (typeof ONBOARDING_BUSINESS_TYPES)[number];

/** Shop types offered at onboarding; labels come from onboarding:businessType.<value>. */
export const BUSINESS_TYPE_OPTIONS: { value: OnboardingBusinessType; icon: LucideIcon }[] = [
  { value: "general_store", icon: Store },
  { value: "pharmacy", icon: Pill },
  { value: "garments", icon: Shirt },
  { value: "electronics", icon: Smartphone },
  { value: "wholesale", icon: Warehouse },
  { value: "other", icon: MoreHorizontal },
];

export const PRINTER_OPTIONS: { value: PrinterType; label: string }[] = [
  { value: "a4", label: "A4 Printer" },
  { value: "thermal", label: "Thermal Receipt Printer" },
];
