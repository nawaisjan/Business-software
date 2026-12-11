import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button, cn } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";

/**
 * Phones only: a page's main buttons kept under the thumb at the bottom of the screen
 * (plans/research/mobile-web.md: Khata's You gave / You got, a bill's Save), however short the
 * page. A spacer keeps the page's last lines clear of it; it clears the iPhone home indicator.
 * Wider screens show the page's own buttons.
 */
export function PhoneActionBar({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <>
      <div aria-hidden="true" className="h-[calc(4.5rem+env(safe-area-inset-bottom))] shrink-0 md:hidden print:hidden" />
      <div
        className={cn(
          "fixed inset-x-0 bottom-0 z-10 flex items-center gap-3 border-t border-neutral-200 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 md:hidden print:hidden",
          className,
        )}
      >
        {children}
      </div>
    </>
  );
}

/** A bill's total and its Save button, at the bottom of a phone. */
export function PhoneSaveBar({
  total,
  label,
  onSave,
  isLoading,
}: {
  /** In paisa. */
  total: number;
  label: string;
  onSave: () => void;
  isLoading?: boolean;
}) {
  const { t } = useTranslation("common");
  return (
    <PhoneActionBar>
      <div className="min-w-0 flex-1">
        <p className="text-caption text-neutral-500">{t("total")}</p>
        <p className="truncate text-headline tabular-nums text-neutral-900">{formatMoney(total)}</p>
      </div>
      <Button className="h-12 flex-1 text-body font-semibold" onClick={onSave} isLoading={isLoading}>
        {label}
      </Button>
    </PhoneActionBar>
  );
}
