/**
 * "Now" for dates people see: bill dates, "today", void and undo dates (plans/research/computer-clock.md).
 * A shop computer's clock can be wrong (a dead clock battery sets it back at every start), so once
 * our server has answered, its time counts: `now()` is this computer's clock plus the difference.
 * The difference is learned on each run and never saved, because a dead battery is wrong by a
 * different amount after each start. Each process keeps its own (the desktop's main process and
 * its screens, the browser); the server never sets one, so there `now()` is `Date.now()`.
 *
 * Technical stamps (created_at defaults, updated_at, a push's deviceTime, PIN lockouts) stay on
 * `Date.now()`: the server already corrects sync edit times by the till's deviceTime.
 */

/** Less than this off counts as right: a reply's Date header is whole seconds and takes a moment to arrive. */
export const CLOCK_WRONG_MS = 2 * 60_000;
/** A learned difference moves only when the new one is this far from it, so "now" doesn't wobble. */
const STEADY_MS = 10_000;

let offset = 0;
/** Known wrong without a difference: offline, and earlier than a time already seen (the clock went back). */
let knownWrong = false;
const listeners = new Set<() => void>();

export const now = (): number => Date.now() + offset;

/** What to add to this computer's clock (0 while it is right, or before the server has answered). */
export const clockOffset = (): number => offset;

/** This computer's clock is wrong: off from the server's, or (offline) earlier than a time already seen. */
export const clockIsWrong = (): boolean => offset !== 0 || knownWrong;

/** For React's useSyncExternalStore: called whenever clockIsWrong() or clockOffset() may have changed. */
export function onClockChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Sets the difference, and whether the clock is wrong anyway (the desktop's screens get both from its main process). */
export function setClock(nextOffset: number, wrong = false): void {
  if (nextOffset === offset && wrong === knownWrong) return;
  offset = nextOffset;
  knownWrong = wrong;
  for (const listener of listeners) listener();
}

/** Our server answered: `dateHeader` is its reply's Date header, `receivedAt` this computer's clock when it arrived. */
export function heardServerTime(dateHeader: string | null | undefined, receivedAt = Date.now()): void {
  const serverTime = dateHeader ? Date.parse(dateHeader) : NaN;
  if (!Number.isFinite(serverTime)) return;
  const difference = serverTime - receivedAt;
  const next = Math.abs(difference) < CLOCK_WRONG_MS ? 0 : difference;
  // The server's time is known now: the difference says it all.
  setClock(next !== 0 && Math.abs(next - offset) < STEADY_MS ? offset : next, false);
}
