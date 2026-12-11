import type { ScannerPushResult, ScannerReceive, ScannerSession } from "@business-suite/api";
import { AuthError } from "./auth";
import { hashToken, newToken } from "./tokens";

/**
 * A phone as a wireless scanner for a till (plans/research/camera-scanning.md, step 2).
 *
 * The till starts a session and shows its link as a QR code; the phone opens it (no sign-in) and
 * sends each code it reads; the till waits for them with a long request. Codes live for seconds,
 * so sessions are kept in this process's memory: a server restart ends them (the till starts a new
 * one), and running several server processes would need a shared store.
 */

/** How long the till's wait lasts before it asks again (well under proxies' 60 s timeouts). */
export const RECEIVE_WAIT_MS = 25_000;
/** A till that stops asking for this long has left the register: its session ends. */
export const TILL_GONE_MS = 2 * 60_000;
/** Codes kept for a till that is between two waits (a phone can't flood it). */
const MAX_QUEUED = 50;
const MAX_CODE_LENGTH = 128;
const ENDED = "This scanner link has ended. Show a new QR code on the till.";

interface Till {
  businessId: string;
  deviceId: string;
}

interface Session extends Till {
  keyHash: string;
  tillName: string;
  codes: string[];
  lastAskedAt: number;
  phoneSeenAt: number | null;
  /** The till's waiting request, answered as soon as a code arrives. */
  wake: (() => void) | null;
}

export function createPhoneScanner(options: { webUrl: string; now?: () => number; waitMs?: number }) {
  const now = options.now ?? Date.now;
  const waitMs = options.waitMs ?? RECEIVE_WAIT_MS;
  const sessions = new Map<string, Session>();

  const alive = (session: Session) => now() - session.lastAskedAt < TILL_GONE_MS;

  function end(id: string) {
    const session = sessions.get(id);
    sessions.delete(id);
    session?.wake?.();
  }

  /** Ends sessions whose till went away (checked whenever a session starts). */
  function sweep() {
    for (const [id, session] of sessions) if (!alive(session)) end(id);
  }

  function owned(till: Till, id: unknown): Session | null {
    const session = sessions.get(String(id ?? ""));
    return session && session.businessId === till.businessId && session.deviceId === till.deviceId && alive(session)
      ? session
      : null;
  }

  return {
    /** One session per till: starting again replaces the old QR code. */
    start(till: Till, tillName: string): ScannerSession {
      sweep();
      for (const [id, session] of sessions) if (session.deviceId === till.deviceId) end(id);
      const id = crypto.randomUUID();
      const key = newToken();
      sessions.set(id, {
        ...till,
        keyHash: hashToken(key),
        tillName,
        codes: [],
        lastAskedAt: now(),
        phoneSeenAt: null,
        wake: null,
      });
      const link = `${id}~${key}`;
      return { id, link, url: `${options.webUrl.replace(/\/+$/, "")}/#/scan/${link}` };
    },

    /** Codes sent since the last ask, at once if there are some; otherwise waits for the next one. */
    async receive(till: Till, id: unknown): Promise<ScannerReceive> {
      let session = owned(till, id);
      if (!session) return { ended: true };
      session.lastAskedAt = now();
      if (!session.codes.length) {
        session.wake?.(); // an older wait from this till (e.g. a reload) gives way
        await new Promise<void>((resolve) => {
          const timer = setTimeout(done, waitMs);
          function done() {
            clearTimeout(timer);
            if (session!.wake === done) session!.wake = null;
            resolve();
          }
          session!.wake = done;
        });
        session = sessions.get(String(id)) ?? null;
        if (!session) return { ended: true };
        session.lastAskedAt = now();
      }
      const codes = session.codes.splice(0);
      return { codes, phoneConnected: session.phoneSeenAt !== null };
    },

    stop(till: Till, id: unknown): void {
      if (owned(till, id)) end(String(id));
    },

    /** From the phone: a code it read, or (no code) that it is open. */
    push(input: { link?: unknown; code?: unknown }): ScannerPushResult {
      const [id = "", key = ""] = String(input.link ?? "").split("~");
      const session = sessions.get(id);
      if (!session || !key || session.keyHash !== hashToken(key) || !alive(session)) throw new AuthError(ENDED, 400);
      const code = typeof input.code === "string" ? input.code.trim() : "";
      if (code.length > MAX_CODE_LENGTH) throw new AuthError("That code is too long to be a barcode.", 400);
      session.phoneSeenAt = now();
      if (code) {
        if (session.codes.length >= MAX_QUEUED) session.codes.shift();
        session.codes.push(code);
      }
      session.wake?.();
      return { tillName: session.tillName };
    },
  };
}

export type PhoneScanner = ReturnType<typeof createPhoneScanner>;
