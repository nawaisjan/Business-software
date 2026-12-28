import type { AppContext, CompleteOnboardingInput, SafeUser } from "@business-suite/core";
import { heardServerTime } from "@business-suite/types";
import { API_CHANNELS } from "./channels";
import type { Invoke } from "./client";
import type { PairingCode, PairingCodeInput } from "./device-types";

/**
 * The API over HTTPS (plans/research/web-app.md): what the server answers on and what a browser
 * sends. Both sides import these names, so they can't drift apart.
 * - Every call: `authorization: Bearer <device token>`; with a signed-in user also the session
 *   header. A PIN login answers with a new session token in that header.
 */
export const SESSION_HEADER = "x-session-token";
/** The desktop app says its version when it syncs, so we can see which tills need an update. */
export const APP_VERSION_HEADER = "x-app-version";
export const API_PATH_PREFIX = "/api/";
export const AUTH_PATHS = {
  signUp: "/auth/sign-up",
  signIn: "/auth/sign-in",
  signOut: "/auth/sign-out",
  pair: "/auth/pair",
  /** A shop that worked offline creates its online login and uploads itself (B5). */
  goOnline: "/auth/go-online",
  pairingCodes: "/auth/pairing-codes",
  /** A new till signs in with the owner's login instead of a code ("Connect to your shop"). */
  connect: "/auth/connect",
  /** A till that stopped being online (or was removed) comes back with the owner's login. */
  reconnect: "/auth/reconnect",
  /** Where the shop stands with us: its trial, paid time, how to pay (ShopStanding). Answers for a stopped shop too. */
  standing: "/auth/standing",
  /** How to reach us, for someone who can't sign in. */
  contact: "/auth/contact",
  /** The owner's one-time link from support: who it is for, then the new password. */
  passwordLink: "/auth/password-link",
  passwordReset: "/auth/password-reset",
  /** A new owner's one-time link from our team: the shop's name and login, filled in for them. */
  invite: "/auth/invite",
  /** The web, "Forgot PIN" without a recovery code: the owner's online password sets a new PIN. */
  ownerPin: "/auth/owner-pin",
  /** "Scan with your phone": a new computer's request (shown as a QR code), its check, and the phone's approval. */
  links: "/auth/links",
  linkCheck: "/auth/links/check",
  linkApprove: "/auth/links/approve",
  /** The shop's computers whose app is older than a version: names, for "Update these computers first". */
  oldTills: "/auth/old-tills",
} as const;

/** The first desktop version that knows batches and expiry: a shop turns them on only when all its tills have it. */
export const BATCHES_APP_VERSION = "0.9.0";

/**
 * A phone as a wireless scanner for a till (plans/research/camera-scanning.md, step 2). The till
 * (desktop or browser, with its device token) starts a session and waits for codes; the phone,
 * not signed in, sends them with the key in the QR code's link.
 */
export const SCANNER_PATHS = {
  start: "/scanner/start",
  /** The till waits here (up to ~25 s) for the phone's codes. */
  receive: "/scanner/receive",
  stop: "/scanner/stop",
  push: "/scanner/push",
} as const;
/** `link` is what the QR code's page holds (`/#/scan/<link>`): the session and its key. */
export type ScannerSession = { id: string; link: string; url: string };
export type ScannerReceive = { codes: string[]; phoneConnected: boolean } | { ended: true };
/** No `code`: the phone says it is open (the till shows "Phone connected"). */
export type ScannerPushInput = { link: string; code?: string };
export type ScannerPushResult = { tillName: string };

/** `/auth/connect`: the branches to choose from, or (one chosen, or only one) a code to redeem at once. */
export type ConnectResponse = { branches: { id: string; name: string }[] } | { code: string; expiresAt: number };

/** `/auth/links`: the link the QR code shows; only the computer keeps the secret. */
export type LinkStart = { id: string; secret: string; url: string; expiresAt: number };
/** `/auth/links/check`: not approved yet, too late, or approved: a one-time code to redeem at once. */
export type LinkCheck = { waiting: true } | { expired: true } | { code: string; deviceName: string };
/** `/auth/links/approve`, from the owner's phone. */
export type LinkApproveInput = { id: string; branchId: string; deviceName: string; pin: string };

/** Why the server didn't accept the caller. Clients react to these codes, never to the message text. */
export const AUTH_ERROR_CODES = {
  /** The device token is missing, unknown or revoked: this browser has to sign in again. */
  deviceSignedOut: "device_signed_out",
  /** The device is fine but nobody is logged in (or the session expired): back to the PIN screen. */
  loginNeeded: "login_needed",
  /** The shop is stopped (not paid): nothing works online until it pays, but nothing is signed out or lost. */
  shopStopped: "shop_stopped",
} as const;
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[keyof typeof AUTH_ERROR_CODES];

/**
 * Where a shop stands with us (plans/Admin panel plan.md), for the owner's reminders and the
 * "paused" page. `lastDay`: the last day of the trial or paid time ("YYYY-MM-DD"); null: no end.
 */
export interface ShopStanding {
  shopName: string;
  status: "trial" | "active" | "late" | "stopped";
  lastDay: string | null;
  /** Days left until `lastDay` ends (0: today is the last); negative: days late; null: no end. */
  daysLeft: number | null;
  /** Late: the last day online still works; null when nothing stops by itself. */
  worksUntil: string | null;
  /** Per month, paisa; 0: not set. */
  monthlyPrice: number;
  howToPay: string;
  /** Our WhatsApp number (923001234567), or "". */
  whatsApp: string;
}

/** Our WhatsApp number (923001234567), or "". */
export type Contact = { whatsApp: string };

/** What an owner's one-time links open with. */
export type PasswordLink = { shopName: string; login: string };
export type ShopInvite = { shopName: string; ownerName: string; login: string };

/** The result of signing up, signing in or pairing: what the client keeps. */
export interface Credentials {
  /** Only when a new device was registered: the client stores it and sends it on every request. */
  deviceToken?: string;
  /** When a user is signed in: sent in the session header. */
  sessionToken?: string;
  device: { id: string; code: string; name: string };
  context: AppContext;
  user: SafeUser | null;
}

/** A refusal or failure from the server; `message` is written for the shopkeeper. */
export class ApiHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: AuthErrorCode,
  ) {
    super(message);
    this.name = "ApiHttpError";
  }
}

export interface HttpTransportOptions {
  /** Where the server is; "" (the default) is the page's own origin. */
  baseUrl?: string;
  /** Where this browser keeps its device token (it outlives the page). */
  deviceToken: { get(): string | null; set(token: string | null): void };
  /** The server answered (true) or couldn't be reached (false). */
  onReachable?(reachable: boolean): void;
  /** The server didn't accept the caller (see AUTH_ERROR_CODES). */
  onAuthError?(code: AuthErrorCode): void;
  /** Shown when the server can't be reached. */
  offlineMessage?: string;
  fetch?: typeof fetch;
}

/**
 * The browser's side of the API: `invoke` for createApi, plus the account calls (sign up, sign
 * in). The session token lives only in memory, like the app's session: a reload means a new PIN
 * login, as on a shop till.
 */
export function createHttpTransport(options: HttpTransportOptions) {
  const baseUrl = options.baseUrl ?? "";
  const doFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  let sessionToken: string | null = null;

  async function post<T>(path: string, body: unknown): Promise<T> {
    const headers: Record<string, string> = { "content-type": "application/json" };
    const device = options.deviceToken.get();
    if (device) headers.authorization = `Bearer ${device}`;
    if (sessionToken) headers[SESSION_HEADER] = sessionToken;

    let response: Response;
    try {
      response = await doFetch(baseUrl + path, { method: "POST", headers, body: JSON.stringify(body) });
    } catch {
      options.onReachable?.(false);
      throw new ApiHttpError(options.offlineMessage ?? "Can't reach the server. Check the internet connection and try again.", 0);
    }
    // A proxy's own error page (502, 504) means the server itself isn't reachable.
    const reachable = response.status !== 502 && response.status !== 503 && response.status !== 504;
    options.onReachable?.(reachable);
    // "Now" on this computer follows the server's clock (a wrong computer clock would date bills wrong).
    if (reachable) heardServerTime(response.headers.get("date"));

    const nextSession = response.headers.get(SESSION_HEADER);
    if (nextSession) sessionToken = nextSession;
    const data = (await response.json().catch(() => ({}))) as { error?: string; code?: AuthErrorCode; result?: unknown };
    if (!response.ok) {
      if (data.code) {
        if (data.code === AUTH_ERROR_CODES.deviceSignedOut) options.deviceToken.set(null);
        // A stopped shop signs nobody out: the same person carries on once it's open again.
        if (data.code !== AUTH_ERROR_CODES.shopStopped) sessionToken = null;
        options.onAuthError?.(data.code);
      }
      throw new ApiHttpError(data.error ?? `The server answered ${response.status}.`, response.status, data.code);
    }
    return data as T;
  }

  async function keep(credentials: Credentials): Promise<Credentials> {
    if (credentials.deviceToken) options.deviceToken.set(credentials.deviceToken);
    sessionToken = credentials.sessionToken ?? null;
    return credentials;
  }

  const invoke: Invoke = async (channel, ...args) => {
    const { result } = await post<{ result: unknown }>(API_PATH_PREFIX + channel, { args });
    // Logging out ended the session on the server.
    if (channel === API_CHANNELS.authLogout) sessionToken = null;
    return result;
  };

  return {
    invoke,
    hasDevice: () => !!options.deviceToken.get(),
    signIn: async (input: { login: string; password: string; deviceName?: string }) =>
      keep(await post<Credentials>(AUTH_PATHS.signIn, input)),
    /** `invite`: the token of our team's link the owner started from, if any. */
    signUp: async (input: {
      login: string;
      password: string;
      onboarding: CompleteOnboardingInput;
      deviceName?: string;
      invite?: string;
    }) => keep(await post<Credentials>(AUTH_PATHS.signUp, input)),
    contact: () => post<Contact>(AUTH_PATHS.contact, {}),
    standing: () => post<ShopStanding>(AUTH_PATHS.standing, {}),
    readPasswordLink: (token: string) => post<PasswordLink>(AUTH_PATHS.passwordLink, { token }),
    /** The new password signs every browser of the shop out, this one too. */
    async resetPassword(input: { token: string; password: string }) {
      await post(AUTH_PATHS.passwordReset, input);
    },
    readInvite: (token: string) => post<ShopInvite>(AUTH_PATHS.invite, { token }),
    replacePin: (input: { userId: string; password: string; newPin: string }) =>
      post<{ recoveryCode: string }>(AUTH_PATHS.ownerPin, input),
    /** The signed-in owner's code for a new till at a branch (Settings → Branches → Add a till), confirmed with their PIN. */
    createPairingCode: (input: PairingCodeInput) => post<PairingCode>(AUTH_PATHS.pairingCodes, input),
    approveLink: (input: LinkApproveInput) => post<void>(AUTH_PATHS.linkApprove, input),
    startPhoneScanner: () => post<ScannerSession>(SCANNER_PATHS.start, {}),
    receivePhoneScans: (id: string) => post<ScannerReceive>(SCANNER_PATHS.receive, { id }),
    stopPhoneScanner: (id: string) => post<void>(SCANNER_PATHS.stop, { id }),
    sendPhoneScan: (input: ScannerPushInput) => post<ScannerPushResult>(SCANNER_PATHS.push, input),
    /** "Sign out of this browser": the server removes this device, then the browser forgets it (even if the server can't be reached). */
    async signOut() {
      try {
        await post(AUTH_PATHS.signOut, {});
      } finally {
        options.deviceToken.set(null);
        sessionToken = null;
      }
    },
  };
}

export type HttpTransport = ReturnType<typeof createHttpTransport>;
