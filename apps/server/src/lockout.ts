/** Wrong passwords: after a few in a row the login is locked for a time that grows (owners and our own team alike). */
export const PASSWORD_ATTEMPTS_BEFORE_LOCK = 5;

/** When a login opens again after this many wrong tries in a row (30 s, doubling, at most 15 min); null: not locked. */
export const lockedUntilAfter = (failedAttempts: number, now: number): number | null =>
  failedAttempts >= PASSWORD_ATTEMPTS_BEFORE_LOCK
    ? now + Math.min(30_000 * 2 ** (failedAttempts - PASSWORD_ATTEMPTS_BEFORE_LOCK), 15 * 60_000)
    : null;

export const waitText = (ms: number) => (ms < 60_000 ? `${Math.ceil(ms / 1000)} seconds` : `${Math.ceil(ms / 60_000)} minutes`);
