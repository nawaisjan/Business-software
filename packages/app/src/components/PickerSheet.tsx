import * as React from "react";
import { ChevronRight, Search } from "lucide-react";
import { Field, Input, Modal, cn } from "@business-suite/ui";

/*
 * Phones (plans/research/mobile-web.md): a customer or an item is picked on a screen of its own,
 * search at the top and big rows, as khata apps do, not from a dropdown the keyboard covers.
 */

/** The picker's screen: its title, a search box that stays put, the rows, and a button at the bottom. */
export function PickerSheet({
  open,
  onOpenChange,
  title,
  search,
  onSearch,
  placeholder,
  autoFocus,
  searchEnd,
  footer,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  search: string;
  onSearch: (text: string) => void;
  placeholder: string;
  /** The keyboard comes up at once (a name is typed more often than scrolled to). */
  autoFocus?: boolean;
  /** Beside the search box, e.g. the camera. */
  searchEnd?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      footer={footer}
      toolbar={
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute start-3.5 top-1/2 z-[1] h-5 w-5 -translate-y-1/2 text-neutral-400"
              aria-hidden="true"
            />
            <Input
              type="search"
              data-autofocus={autoFocus || undefined}
              aria-label={placeholder}
              placeholder={placeholder}
              value={search}
              onChange={(e) => onSearch(e.target.value)}
              className="ps-11 max-md:ps-11"
            />
          </div>
          {searchEnd}
        </div>
      }
    >
      <ul className="-mx-4 -mt-5">{children}</ul>
    </Modal>
  );
}

/** One row: a picture or initials, a name and a line under it, and something at the end. */
export function PickerRow({
  start,
  title,
  sub,
  end,
  selected,
  onClick,
}: {
  start?: React.ReactNode;
  title: React.ReactNode;
  sub?: React.ReactNode;
  end?: React.ReactNode;
  selected?: boolean;
  onClick: () => void;
}) {
  return (
    <li className="border-b border-neutral-100">
      <button
        type="button"
        aria-pressed={selected}
        onClick={onClick}
        className={cn(
          "flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-start active:bg-neutral-100",
          selected && "bg-accent-50",
        )}
      >
        {start}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-medium text-neutral-900">{title}</span>
          {sub && <span className="block truncate text-caption text-neutral-500">{sub}</span>}
        </span>
        {end}
      </button>
    </li>
  );
}

/** A message in place of rows: loading, nothing found, a failure. */
export function PickerNote({ children }: { children: React.ReactNode }) {
  return <li className="px-4 py-6 text-center text-body text-neutral-500">{children}</li>;
}

/** On the form: a box showing what's picked; tapping it opens the picker. */
export function PickerField({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Field label={label}>
      {({ id }) => (
        <button
          id={id}
          type="button"
          onClick={onClick}
          className="flex h-12 w-full items-center gap-3 rounded-xl border border-neutral-300 bg-white px-4 text-start text-[16px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
        >
          <span className="flex min-w-0 flex-1 items-center gap-2.5">{children}</span>
          <ChevronRight className="h-5 w-5 shrink-0 text-neutral-400 rtl:rotate-180" aria-hidden="true" />
        </button>
      )}
    </Field>
  );
}
