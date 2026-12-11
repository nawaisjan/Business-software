import * as React from "react";
import { create } from "zustand";
import type { BackTarget } from "../components/BackLink";

/**
 * What the phone's top bar shows for the page (plans/research/mobile-web.md): its back arrow and
 * its title (the page's own big title is hidden on phones, as in native apps). Pages say it through
 * PageHeader. A page with a back arrow is an inner page: no tab bar under it.
 */
export const usePageBar = create<{ title: string | null; back: BackTarget | null; action: PhoneAction | null }>(() => ({
  title: null,
  back: null,
  action: null,
}));

/** The page's own floating button on phones ("+ Add customer"), in place of the general "+". */
export type PhoneAction = { label: string; onClick: () => void; disabled?: boolean };

const setTitle = (title: string | null) => {
  if (usePageBar.getState().title !== title) usePageBar.setState({ title });
};

/** Puts the text of the page's title (PageHeader's heading) in the top bar, kept up to date. */
export function useReportTitle(ref: React.RefObject<HTMLElement | null>) {
  React.useEffect(() => setTitle(ref.current?.textContent ?? null));
  React.useEffect(() => () => setTitle(null), []);
}

/** The top bar's title, for a page with a heading of its own (POS, Settings, an item). */
export function usePageTitle(title: string | null | undefined) {
  React.useEffect(() => setTitle(title ?? null), [title]);
  React.useEffect(() => () => setTitle(null), []);
}

/** The page's back arrow, for the top bar (none = a top-level page). */
export function useReportBack(back: BackTarget | undefined) {
  React.useEffect(() => {
    usePageBar.setState({ back: back ?? null });
  });
  React.useEffect(() => () => usePageBar.setState({ back: null }), []);
}

/** The page's floating button on phones; none = the general "+". */
export function useReportPhoneAction(action: PhoneAction | null) {
  React.useEffect(() => {
    usePageBar.setState({ action });
  });
  React.useEffect(() => () => usePageBar.setState({ action: null }), []);
}
