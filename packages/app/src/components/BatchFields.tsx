import * as React from "react";
import { useTranslation } from "react-i18next";
import { Input, cn } from "@business-suite/ui";
import { formatExpiry, parseExpiry, type BatchInput } from "@business-suite/core/client";

/** An expiry month box can't be read: kept as an impossible date, so saving shows the schema's message. */
const UNREADABLE = -1;

/**
 * A batch as printed on the box: its number and expiry month (plans/research/batches-and-expiry.md).
 * Used wherever stock comes in: Add item (opening stock), purchase lines, Stock in.
 */
export function BatchFields({
  value,
  onChange,
  errors,
  compact,
  className,
}: {
  value: BatchInput | null | undefined;
  onChange: (value: BatchInput) => void;
  errors?: { batchNo?: string; expiresOn?: string };
  /** On a bill line: no labels shown, only placeholders (screen readers still get them). */
  compact?: boolean;
  className?: string;
}) {
  const { t } = useTranslation("items");
  const batchNo = value?.batchNo ?? "";
  const expiresOn = value?.expiresOn ?? null;
  // What is typed, kept while it is half-typed; follows a new value from outside (a reset form).
  const [expiryText, setExpiryText] = React.useState(expiresOn && expiresOn > 0 ? formatExpiry(expiresOn) : "");
  React.useEffect(() => {
    if (expiresOn === null) setExpiryText((typed) => (parseExpiry(typed) === null ? typed : ""));
    else if (expiresOn > 0) setExpiryText((typed) => (parseExpiry(typed) === expiresOn ? typed : formatExpiry(expiresOn)));
  }, [expiresOn]);
  const unreadable = expiryText.trim() !== "" && parseExpiry(expiryText) === undefined;

  return (
    <div className={cn("grid grid-cols-[minmax(0,1fr)_7rem] items-start gap-2", className)}>
      <Input
        label={compact ? undefined : t("batch.number")}
        aria-label={t("batch.number")}
        placeholder={t("batch.numberPlaceholder")}
        autoComplete="off"
        value={batchNo}
        onChange={(e) => onChange({ batchNo: e.target.value, expiresOn })}
        error={errors?.batchNo}
      />
      <Input
        label={compact ? undefined : t("batch.expiry")}
        aria-label={t("batch.expiry")}
        placeholder={t("batch.expiryPlaceholder")}
        inputMode="numeric"
        autoComplete="off"
        value={expiryText}
        onChange={(e) => {
          setExpiryText(e.target.value);
          const parsed = parseExpiry(e.target.value);
          onChange({ batchNo, expiresOn: parsed === undefined ? UNREADABLE : parsed });
        }}
        error={unreadable ? t("batch.expiryBad") : errors?.expiresOn}
      />
    </div>
  );
}

const TAG = {
  expired: "bg-danger-50 text-danger-700",
  soon: "bg-warning-50 text-warning-800",
  stopped: "bg-neutral-100 text-neutral-700",
} as const;

/** A batch's state: "Expired", "Expires soon" or "Not for sale". */
export function BatchTag({ tone, children }: { tone: keyof typeof TAG; children: React.ReactNode }) {
  return <span className={cn("whitespace-nowrap rounded-full px-2 py-0.5 text-caption font-medium", TAG[tone])}>{children}</span>;
}
