import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Search, Loader2, CornerDownLeft, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "../lib/cn";
import { useBackCloses } from "../lib/use-back-closes";
import { Kbd } from "./Kbd";

export interface CommandItem {
  id: string;
  label: string;
  /** Secondary text on the right/below, e.g. SKU, phone, amount. */
  hint?: string;
  icon?: LucideIcon;
  /** Extra words that should match the search (e.g. "khata", "bill"). */
  keywords?: string[];
  onSelect: () => void;
}

export interface CommandGroup {
  id: string;
  heading: string;
  items: CommandItem[];
}

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: string;
  onQueryChange: (query: string) => void;
  /** Already filtered/ranked by the caller (local groups can use filterCommandItems). */
  groups: CommandGroup[];
  isSearching?: boolean;
  placeholder?: string;
  emptyText?: string;
  /** Accessible title of the dialog. */
  title?: string;
  hints?: { navigate: string; select: string; close: string };
}

/** Case-insensitive match of every word in the query against label, hint and keywords. */
export function filterCommandItems(items: CommandItem[], query: string): CommandItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return items;
  return items.filter((item) => {
    const haystack = [item.label, item.hint ?? "", ...(item.keywords ?? [])].join(" ").toLowerCase();
    return words.every((w) => haystack.includes(w));
  });
}

/**
 * Ctrl/Cmd+K palette (plan §5.3): grouped results, ↑/↓ to move (wraps), Enter to run,
 * Escape to close. The caller owns the data (so it can respect permissions and search
 * the database); this component owns keyboard, focus and layout.
 */
export function CommandPalette({
  open,
  onOpenChange,
  query,
  onQueryChange,
  groups,
  isSearching,
  placeholder = "Search or jump to…",
  emptyText = "No results",
  title = "Command palette",
  hints = { navigate: "to move", select: "to open", close: "to close" },
}: CommandPaletteProps) {
  const visibleGroups = groups.filter((g) => g.items.length > 0);
  const flat = visibleGroups.flatMap((g) => g.items);
  const [active, setActive] = React.useState(0);
  const listRef = React.useRef<HTMLDivElement>(null);
  const listId = React.useId();
  useBackCloses(open, () => onOpenChange(false));

  // Reset the highlight whenever the result set changes.
  const flatKey = flat.map((i) => i.id).join("|");
  React.useEffect(() => setActive(0), [flatKey]);

  React.useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function run(item: CommandItem | undefined) {
    if (!item) return;
    onOpenChange(false);
    item.onSelect();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (flat.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % flat.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + flat.length) % flat.length);
    } else if (e.key === "Home" && e.ctrlKey) {
      setActive(0);
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(flat[active]);
    }
  }

  let index = -1;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-neutral-900/40 data-[state=open]:animate-in data-[state=open]:fade-in" />
        {/* Centred with physical left-1/2 on purpose: centring is the same in LTR and RTL, while start-1/2 + -translate-x-1/2 lands off-centre in Urdu/Pashto. */}
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[12vh] z-50 flex w-full max-w-xl -translate-x-1/2 flex-col overflow-hidden rounded-xl bg-white shadow-overlay focus:outline-none max-md:inset-0 max-md:max-w-none max-md:translate-x-0 max-md:rounded-none max-md:pt-[env(safe-area-inset-top)]"
        >
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          <div className="flex items-center gap-3 border-b border-neutral-100 px-4">
            {isSearching ? (
              <Loader2 className="h-5 w-5 shrink-0 animate-spin text-neutral-400" aria-hidden="true" />
            ) : (
              <Search className="h-5 w-5 shrink-0 text-neutral-400" aria-hidden="true" />
            )}
            <input
              autoFocus
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={placeholder}
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={flat[active] ? `${listId}-${active}` : undefined}
              aria-autocomplete="list"
              className="h-14 flex-1 bg-transparent text-body text-neutral-900 placeholder:text-neutral-400 focus:outline-none"
            />
            <span className="max-md:hidden">
              <Kbd>Esc</Kbd>
            </span>
            {/* Phones have no Esc key. */}
            <Dialog.Close asChild>
              <button
                aria-label="Close"
                className="-me-2 flex h-11 w-11 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 md:hidden"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            className="max-h-[min(60vh,28rem)] overflow-y-auto p-2 max-md:max-h-none max-md:flex-1"
          >
            {flat.length === 0 ? (
              <p className="px-3 py-10 text-center text-body text-neutral-500">{isSearching ? "…" : emptyText}</p>
            ) : (
              visibleGroups.map((group) => (
                <div key={group.id} role="group" aria-label={group.heading} className="mb-1 last:mb-0">
                  <p className="px-3 pb-1 pt-2 text-caption font-semibold uppercase tracking-wide text-neutral-400">
                    {group.heading}
                  </p>
                  {group.items.map((item) => {
                    index += 1;
                    const i = index;
                    const Icon = item.icon;
                    const selected = i === active;
                    return (
                      <div
                        key={item.id}
                        id={`${listId}-${i}`}
                        data-index={i}
                        role="option"
                        aria-selected={selected}
                        onMouseMove={() => setActive(i)}
                        onClick={() => run(item)}
                        className={cn(
                          "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5",
                          selected ? "bg-accent-50 text-neutral-900" : "text-neutral-700",
                        )}
                      >
                        {Icon && (
                          <Icon
                            className={cn("h-4 w-4 shrink-0", selected ? "text-accent-600" : "text-neutral-400")}
                            aria-hidden="true"
                          />
                        )}
                        <span className="min-w-0 flex-1 truncate text-body">{item.label}</span>
                        {item.hint && (
                          <span className="shrink-0 truncate text-caption text-neutral-500 tabular-nums">{item.hint}</span>
                        )}
                        {selected && <CornerDownLeft className="h-4 w-4 shrink-0 text-neutral-400" aria-hidden="true" />}
                      </div>
                    );
                  })}
                </div>
              ))
            )}
          </div>
          <div className="flex items-center gap-4 border-t border-neutral-100 bg-neutral-50 px-4 py-2 text-caption text-neutral-500 max-md:hidden">
            <span className="flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> {hints.navigate}
            </span>
            <span className="flex items-center gap-1">
              <Kbd>Enter</Kbd> {hints.select}
            </span>
            <span className="flex items-center gap-1">
              <Kbd>Esc</Kbd> {hints.close}
            </span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
