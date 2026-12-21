import * as React from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { cn, ErrorState, Loading, SkeletonRows } from "@business-suite/ui";
import { errorText } from "../lib/api";

/** A page: its title (and back arrow), search and filters, its buttons, then the content. */
export function Page({
  title,
  badge,
  back,
  actions,
  toolbar,
  children,
}: {
  title: string;
  badge?: React.ReactNode;
  back?: { to: string; label: string };
  actions?: React.ReactNode;
  toolbar?: React.ReactNode;
  children: React.ReactNode;
}) {
  React.useEffect(() => {
    document.title = `${title} · Business Suite Admin`;
  }, [title]);
  return (
    <>
      <header className="sticky top-0 z-20 flex flex-wrap items-center gap-x-4 gap-y-3 bg-neutral-50 pb-4 pt-5 md:pt-7">
        <div className={cn("flex min-w-0 flex-1 items-center gap-2", badge && "max-sm:basis-full")}>
          {back && (
            <Link
              to={back.to}
              aria-label={back.label}
              title={back.label}
              className="-ms-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </Link>
          )}
          <h1 className="text-headline md:truncate text-neutral-900">{title}</h1>
          {badge}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        {toolbar && <div className="flex min-w-0 basis-full flex-wrap items-center gap-2">{toolbar}</div>}
      </header>
      {/* pt-px: a card's outline sits just outside it, where the sticky title would cover it. */}
      <div className="flex flex-col gap-5 pt-px">{children}</div>
    </>
  );
}

interface QueryLike<T> {
  data: T | undefined;
  error: unknown;
  isFetching: boolean;
  refetch: () => unknown;
}

/** A page's data: a skeleton while it loads, the reason and "Try again" when it fails, then the content. */
export function QueryView<T>({
  query,
  loading = <SkeletonRows />,
  children,
}: {
  query: QueryLike<T>;
  loading?: React.ReactNode;
  children: (data: T) => React.ReactNode;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.error)
    return (
      <ErrorState
        title="Couldn't load this"
        description={errorText(query.error)}
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  return <Loading label="Loading">{loading}</Loading>;
}

/** One of several views of a page (a status, a tab), as a row of pills. `count` shows how many are in it. */
export function Pills<V extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: V;
  options: { value: V; label: string; count?: number }[];
  onChange: (value: V) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex min-w-0 gap-1 overflow-x-auto [scrollbar-width:none] max-md:-mx-4 max-md:w-[calc(100%+2rem)] max-md:px-4"
    >
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex h-9 min-h-0 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-caption font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500",
              on ? "bg-neutral-900 text-white" : "text-neutral-600 hover:bg-neutral-200/60",
            )}
          >
            {option.label}
            {option.count != null && (
              <span className={cn("tabular-nums", on ? "text-white/70" : "text-neutral-400")}>{option.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** The reason an action failed, above its buttons. */
export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-lg bg-danger-50 px-4 py-2.5 text-body text-danger-700">
      {errorText(error)}
    </p>
  );
}
