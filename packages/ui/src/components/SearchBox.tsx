import * as React from "react";
import { Search, X } from "lucide-react";
import { cn } from "../lib/cn";

/** The search box at the start of a toolbar: always visible, applied as you type (after a short pause). */
export function SearchBox({
  value,
  placeholder,
  onSearch,
  className,
  clearLabel,
}: {
  value: string;
  placeholder: string;
  onSearch: (text: string) => void;
  className?: string;
  /** Name of the ✕ button. */
  clearLabel: string;
}) {
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => setDraft(value), [value]);
  React.useEffect(() => {
    if (draft.trim() === value) return;
    const timer = setTimeout(() => onSearch(draft.trim()), 300);
    return () => clearTimeout(timer);
  }, [draft, value, onSearch]);
  return (
    <div className={cn("relative w-full sm:min-w-44 sm:max-w-72 sm:flex-1", className)}>
      <Search
        className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400"
        aria-hidden="true"
      />
      <input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && onSearch(draft.trim())}
        className="h-9 w-full rounded-full border border-neutral-200 bg-white pe-8 ps-9 text-body text-neutral-900 placeholder:text-neutral-400 focus:border-accent-400 focus:outline-none focus:ring-2 focus:ring-accent-100 [&::-webkit-search-cancel-button]:hidden"
      />
      {draft && (
        <button
          type="button"
          aria-label={clearLabel}
          onClick={() => {
            setDraft("");
            onSearch("");
          }}
          className="absolute end-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-600"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
