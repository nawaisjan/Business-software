import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Who is writing, and from which till: set once per request at the API boundary (the desktop's
 * `handle()`, the server's request hook) and read where a write is stamped — `updated_by` on
 * editable rows, the device code on document numbers and shifts (plans/research/sync-ready-data.md).
 */
export interface Writer {
  /** The signed-in user; null for writes no one is signed in for (setup). */
  userId: string | null;
  /** This till's code ("A", "B", …): prefixes its document numbers. */
  deviceCode: string;
}

const writers = new AsyncLocalStorage<Writer>();

/** Runs `fn` (and everything it awaits) as `writer`. */
export function runAsWriter<T>(writer: Writer, fn: () => T): T {
  return writers.run(writer, fn);
}

/** The writer of the current call, if one was set. */
export function currentWriter(): Writer | undefined {
  return writers.getStore();
}

/** The first till's code — and the one used by writes outside any writer context (tests, scripts). */
export const FIRST_DEVICE_CODE = "A";

/** The code of the device the current write comes from. */
export function currentDeviceCode(): string {
  return currentWriter()?.deviceCode ?? FIRST_DEVICE_CODE;
}
