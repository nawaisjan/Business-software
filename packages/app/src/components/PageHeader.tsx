import * as React from "react";
import { Link, NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { LucideIcon } from "lucide-react";
import { Info, MoreHorizontal, Plus } from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  OnColor,
  PHONE_BAND,
  cn,
  useIsPhone,
} from "@business-suite/ui";
import { BackLink, type BackTarget } from "./BackLink";
import { useReportBack, useReportPhoneAction, useReportTitle, type PhoneAction } from "../lib/page-bar";

/**
 * The one header every page uses (plans/research/page-layout.md): back arrow (sub-pages),
 * title, the page's search and filters, then its buttons — one row, stuck to the top while the
 * page scrolls. On narrow screens the filters drop to a line of their own under the title.
 * Phones (plans/research/mobile-web.md), like khata apps: the top bar shows the title and back
 * arrow; the buttons and tabs sit on a band of the brand colour under it, with the page's summary
 * card (`summary`) half over the band; then the search on a line of its own and the filter chips
 * one row that scrolls sideways, the page's other buttons at its end. The main button (`primary`)
 * floats at the bottom of the screen ("+ Add item"), as khata apps do.
 * Actions: at most one primary button (last), two others, the rest in a MoreMenu.
 */
export function PageHeader({
  title,
  back,
  info,
  search,
  toolbar,
  actions,
  tabs,
  summary,
  primary,
}: {
  title: React.ReactNode;
  back?: BackTarget;
  /** A short explanation shown from an (i) beside the title, instead of a line of text under it. */
  info?: string;
  /** The list's <SearchBox>. */
  search?: React.ReactNode;
  /** Filters, date: ListToolbar's <ToolbarFilter>, <DateRangeButton>. */
  toolbar?: React.ReactNode;
  /** Buttons, primary last: <ExportMenu>, <MoreMenu>, <Button>. */
  actions?: React.ReactNode;
  /** Sibling pages of one menu entry (Items: Products · Stock · Reorder), on a line under the title. */
  tabs?: PageTab[];
  /** Phones only: the page's headline figures (Khata: you'll give / you'll get), on the coloured band. */
  summary?: React.ReactNode;
  /** The page's main button ("Add item"): last of the buttons; on phones it floats at the bottom. */
  primary?: PrimaryAction | false | null;
}) {
  const titleRef = React.useRef<HTMLHeadingElement>(null);
  useReportTitle(titleRef);
  useReportBack(back);
  const isPhone = useIsPhone();
  useReportPhoneAction(isPhone && primary ? primary : null);
  const shownSummary = isPhone && summary;
  // Phones: the buttons go at the end of the filter row, when there is one; else on the band.
  const actionsInRow = isPhone && !!actions && !!(search || toolbar);
  const buttons = (actions || (primary && !isPhone)) && (
    <>
      {actions}
      {primary && !isPhone && (
        <Button size="sm" onClick={primary.onClick} disabled={primary.disabled}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {primary.label}
        </Button>
      )}
    </>
  );
  const band = !!((buttons && !actionsInRow) || tabs || shownSummary);
  // Phones: the top bar has the title, so a header with nothing else takes no room.
  const phoneEmpty = !search && !toolbar && !band;
  return (
    <header
      className={cn(
        "z-20 -mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 bg-neutral-50 pt-4 md:sticky md:pb-4 md:-top-6 md:-mt-6 md:pt-6 print:static print:m-0 print:p-0",
        phoneEmpty && "max-md:hidden",
      )}
    >
      <div className="flex min-w-0 items-center gap-1 max-md:hidden">
        {/* Phones: the top bar carries the title and back arrow. */}
        {back && (
          <span className="max-md:hidden">
            <BackLink {...back} />
          </span>
        )}
        <h1 ref={titleRef} className="truncate text-headline text-neutral-900">
          {title}
        </h1>
        {info && (
          <span title={info} className="text-neutral-400 print:hidden">
            <Info className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">{info}</span>
          </span>
        )}
      </div>
      {(search || toolbar) && (
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 max-lg:order-last max-lg:basis-full print:hidden">
          {search}
          {(toolbar || actionsInRow) && (
            <div className="contents max-md:-mx-4 max-md:flex max-md:basis-[calc(100%+2rem)] max-md:gap-2 max-md:overflow-x-auto max-md:px-4 max-md:[scrollbar-width:none] max-md:[&>*]:shrink-0">
              {toolbar}
              {actionsInRow && actions}
            </div>
          )}
        </div>
      )}
      {band && (
        <div
          className={cn(
            "max-md:order-[-2] max-md:-mx-4 max-md:-mt-4 max-md:flex max-md:basis-[calc(100%+2rem)] max-md:flex-col max-md:gap-3 max-md:px-4 max-md:pb-3 md:contents",
            PHONE_BAND.accent,
            shownSummary && "max-md:pb-[4.5rem]",
          )}
        >
          {buttons && !actionsInRow && (
            <OnColor on={isPhone}>
              <div className="ms-auto flex shrink-0 items-center gap-2 max-md:flex-wrap max-md:justify-end print:hidden">
                {buttons}
              </div>
            </OnColor>
          )}
          {tabs && (
            <nav className="order-last flex basis-full gap-1 border-b border-neutral-200 max-md:-mb-3 max-md:overflow-x-auto max-md:border-white/25 max-md:[scrollbar-width:none] print:hidden">
              {tabs.map((tab) => (
                <NavLink
                  key={tab.to}
                  to={tab.to}
                  end
                  className={({ isActive }) =>
                    cn(
                      tabClass(isActive),
                      "max-md:flex-1 max-md:px-4 max-md:pb-3 max-md:text-center",
                      isActive ? "max-md:border-white max-md:text-white" : "max-md:text-white/75 max-md:hover:text-white",
                    )
                  }
                >
                  {tab.label}
                </NavLink>
              ))}
            </nav>
          )}
        </div>
      )}
      {shownSummary && <div className="relative order-[-1] -mt-14 basis-full">{summary}</div>}
    </header>
  );
}

export type PrimaryAction = PhoneAction;

/** One underlined tab (page tabs here; a page's own section tabs, e.g. an item's Sales). */
export const tabClass = (active: boolean) =>
  cn(
    "-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 pb-2 text-body font-medium transition-colors",
    active ? "border-accent-600 text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-800",
  );

export interface PageTab {
  to: string;
  label: string;
}

export interface MoreMenuItem {
  label: string;
  icon?: LucideIcon;
  /** A link (Import, Cheques) or an action (Export as Excel). */
  to?: string;
  onSelect?: () => void;
  disabled?: boolean;
  /** Deletes or cancels something: in red. */
  danger?: boolean;
}

/** The entries of a "⋯" menu (a page's MoreMenu, a list row's RowMenu). */
export function MenuItems({ items }: { items: (MoreMenuItem | false | null | undefined)[] }) {
  return items
    .filter((i): i is MoreMenuItem => !!i)
    .map((item) => {
      const body = (
        <>
          {item.icon && (
            <item.icon className={cn("h-4 w-4", item.danger ? "text-danger-400" : "text-neutral-400")} aria-hidden="true" />
          )}
          {item.label}
        </>
      );
      const className = item.danger ? "text-danger-600" : undefined;
      return item.to ? (
        <DropdownMenuItem key={item.label} asChild className={className}>
          <Link to={item.to}>{body}</Link>
        </DropdownMenuItem>
      ) : (
        <DropdownMenuItem key={item.label} disabled={item.disabled} onSelect={item.onSelect} className={className}>
          {body}
        </DropdownMenuItem>
      );
    });
}

/**
 * "⋯": a page's less-used actions, so the header keeps at most three buttons. Hidden when empty.
 * `quiet` (no border) when it sits inside a card, e.g. on each account.
 */
export function MoreMenu({
  items,
  label,
  quiet,
}: {
  items: (MoreMenuItem | false | null | undefined)[];
  label?: string;
  quiet?: boolean;
}) {
  const { t } = useTranslation("common");
  if (!items.some(Boolean)) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={quiet ? "ghost" : "outline"}
          size="sm"
          className={quiet ? "h-8 w-8 px-0 text-neutral-500" : undefined}
          aria-label={label ?? t("moreActions")}
          title={label ?? t("moreActions")}
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <MenuItems items={items} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
