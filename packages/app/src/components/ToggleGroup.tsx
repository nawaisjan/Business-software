import { Button } from "@business-suite/ui";

/** A row of buttons where exactly one is on (report views, filters, "Paid by"). */
export function ToggleGroup<V extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  /** Read by screen readers; the group has no visible label. */
  label: string;
  value: V;
  options: { value: V; label: string }[];
  onChange: (value: V) => void;
  className?: string;
}) {
  return (
    <div className={className ?? "flex flex-wrap gap-2"} role="group" aria-label={label}>
      {options.map((o) => (
        <Button
          key={o.value}
          type="button"
          size="sm"
          variant={value === o.value ? "secondary" : "ghost"}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </Button>
      ))}
    </div>
  );
}
