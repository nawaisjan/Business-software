import { Store, Warehouse, Wrench, MoreHorizontal, type LucideIcon } from "lucide-react";
import type { Language, BusinessType, PrinterType } from "@business-suite/types";

/** Shared between OnboardingWizard and Settings — same languages, same wording either place. */
export const LANGUAGE_OPTIONS: { value: Language; label: string }[] = [
  { value: "ur", label: "اردو (Urdu)" },
  { value: "ur-roman", label: "Roman Urdu" },
  { value: "en", label: "English" },
  { value: "ps", label: "پښتو (Pashto)" },
];

export const BUSINESS_TYPE_OPTIONS: { value: BusinessType; label: string; icon: LucideIcon }[] = [
  { value: "retail", label: "Retail", icon: Store },
  { value: "wholesale", label: "Wholesale", icon: Warehouse },
  { value: "service", label: "Service", icon: Wrench },
  { value: "other", label: "Other", icon: MoreHorizontal },
];

export const PRINTER_OPTIONS: { value: PrinterType; label: string }[] = [
  { value: "a4", label: "A4 Printer" },
  { value: "thermal", label: "Thermal Receipt Printer" },
];
