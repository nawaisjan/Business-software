import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import type Database from "better-sqlite3";
import type { DbClient } from "@business-suite/db";
import type { SafeUser } from "@business-suite/core";
import {
  API_CHANNELS,
  API_PATH_PREFIX,
  APP_VERSION_HEADER,
  AUTH_ERROR_CODES,
  AUTH_PATHS,
  SCANNER_PATHS,
  SESSION_HEADER,
  type GoOnlineInput,
  type ScannerReceive,
  type ScannerSession,
  type ConnectResponse,
  type Contact,
  type JoinShopInput,
  type JoinShopResult,
  type LinkCheck,
  type LinkCode,
  type LinkStart,
  type LinkStatus,
  type PairingCode,
  type PairingCodeInput,
  type ShopStanding,
  type SyncStatus,
} from "@business-suite/api";
import { CLOCK_WRONG_MS, clockIsWrong, clockOffset, heardServerTime, now, setClock } from "@business-suite/types";
import type { GoOnlineResponse, SyncTransport } from "@business-suite/sync";
import { bootstrap, differencesOnline, goOnlineRows, startFirstUpload, syncNow, waitingCount } from "@business-suite/sync/client";
import { backupInto } from "./backups";

const require = createRequire(import.meta.url);
const { app, safeStorage } = require("electron") as typeof import("electron");

/**
 * This computer's link to the shop online (plans/research/sync-engine.md, B5): going online, joining
 * a shop with a code, adding a till, and the background sync with its status for the badge.
 * Selling never waits for any of it: the shop's data stays on this computer, changes queue in the
 * outbox and go up whenever the server can be reached.
 */

/**
 * Where the shop lives online. One address for now; the control centre's lookup comes later. The
 * installed app uses the online server (Hostinger, temporary address until the shop's own domain);
 * a development run uses a local one. BS_SERVER_URL overrides both (tests, trying another server).
 */
const ONLINE_SERVER = "https://glowing-darkorange-jellyfish-69.hostingersite.com";
const SERVER = (process.env.BS_SERVER_URL ?? (app.isPackaged ? ONLINE_SERVER : "http://localhost:3000")).replace(/\/+$/, "");
const EVERY_MS = 10_000;
/** How often the time of the last sync is saved, for after a restart. */
const REMEMBER_SYNC_MS = 60 * 60_000;
/** A first upload is checked this many times (writes made meanwhile can race a check) before it is called a mismatch. */
const CHECKS_BEFORE_MISMATCH = 3;

/** The link, in a file of this computer (never in the synced database). The token is encrypted when the system allows. */
interface Connection {
  token: string;
  encrypted: boolean;
  /** The first upload of a shop that worked offline is still running: rows queued. */
  uploadTotal?: number;
  /** A new till still downloading the shop (resumed on the next start). */
  joiningDeviceId?: string;
  /** When it last synced, saved now and then: a computer that stays offline is reminded (SyncReminder). */
  lastSyncedAt?: number;
}

const connectionPath = () => path.join(app.getPath("userData"), "sync.json");
/** Written when the owner stops being online: the first upload still to finish, if any ("Put online again"). */
const stoppedPath = () => path.join(app.getPath("userData"), "sync-stopped.json");
interface Stopped {
  at: number;
  uploadTotal?: number;
}
function readStopped(): Stopped | null {
  try {
    return JSON.parse(fs.readFileSync(stoppedPath(), "utf8")) as Stopped;
  } catch {
    return null;
  }
}

function readConnection(): (Omit<Connection, "token" | "encrypted"> & { token: string }) | null {
  try {
    const saved = JSON.parse(fs.readFileSync(connectionPath(), "utf8")) as Connection;
    const token = saved.encrypted ? safeStorage.decryptString(Buffer.from(saved.token, "base64")) : saved.token;
    return { ...saved, token };
  } catch {
    return null;
  }
}

function writeConnection(connection: Omit<Connection, "encrypted">): void {
  const encrypted = safeStorage.isEncryptionAvailable();
  const saved: Connection = {
    ...connection,
    token: encrypted ? safeStorage.encryptString(connection.token).toString("base64") : connection.token,
    encrypted,
  };
  const file = connectionPath();
  // Write then rename, so a crash mid-write never leaves a half-written file.
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(saved, null, 2), { mode: 0o600 });
  fs.renameSync(`${file}.tmp`, file);
}

/** The server couldn't be reached (no internet, server down): keep working, try again later. */
class OfflineError extends Error {}
/** The server answered with a refusal. */
class ServerError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function request(url: string, body: unknown, headers: Record<string, string> = {}, timeoutMs = 60_000): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(SERVER + url, {
      method: "POST",
      headers: { "content-type": "application/json", [APP_VERSION_HEADER]: app.getVersion(), ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new OfflineError("Can't reach the shop online. Check the internet connection and try again.");
  }
  // Bill dates follow the server's clock from now on (this computer's may be wrong). A proxy's error page isn't our server.
  if (res.status < 502 || res.status > 504) heardServerTime(res.headers.get("date"));
  return res;
}

async function post<T>(url: string, body: unknown, headers: Record<string, string> = {}, timeoutMs?: number): Promise<T> {
  const res = await request(url, body, headers, timeoutMs);
  const json = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) throw new ServerError(json.error ?? `The server answered ${res.status}.`, res.status, json.code);
  return json;
}

/** How to reach us, as set in our Admin panel; for any computer, online shop or not. Quick, since someone waits for it. */
export const askContact = () => post<Contact>(AUTH_PATHS.contact, {}, {}, 4_000);

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

export interface SyncHooks {
  /** Changes made elsewhere arrived (refresh the session's shop details). */
  onReceived: () => Promise<void>;
  /** A new till finished downloading the shop: it is now this computer's device. */
  onJoined: (deviceId: string) => Promise<void>;
}

export function createSync(db: DbClient, hooks: SyncHooks) {
  const sqlite = db.$client as Database.Database;
  let connection = readConnection();
  let stopped = connection ? null : readStopped();
  let state: SyncStatus["state"] = "synced";
  let message: string | null = null;
  let failure: SyncStatus["failure"] = null;
  let lastSyncedAt: number | null = connection?.lastSyncedAt ?? null;
  // Offline, a clock earlier than the last sync has gone back (a dead clock battery): warn until the server answers.
  if (lastSyncedAt && Date.now() < lastSyncedAt - CLOCK_WRONG_MS) setClock(0, true);
  let received = 0;
  let download: SyncStatus["download"] = null;
  let failedChecks = 0;
  let running: Promise<void> | null = null;
  let timer: NodeJS.Timeout | null = null;
  /** The QR code this computer shows ("Scan with your phone"), and the check under way. */
  let link: { id: string; secret: string } | null = null;
  let checking: Promise<LinkStatus> | null = null;

  const send: SyncTransport = (url, body) => post(url, body, bearer(connection!.token));

  function status(): SyncStatus {
    const waiting = connection ? waitingCount(db) : 0;
    const total = connection?.uploadTotal;
    return {
      mode: connection ? "online" : stopped ? "stopped" : "local",
      state: connection ? state : "synced",
      waiting,
      lastSyncedAt,
      failure: connection ? failure : null,
      upload: total ? { sent: Math.max(0, Math.min(total, total - waiting)), total } : null,
      download,
      message,
      received,
      server: SERVER,
      clock: { offset: clockOffset(), wrong: clockIsWrong() },
    };
  }

  /** What a failed round means for the badge. */
  function failed(err: unknown) {
    if (err instanceof OfflineError) {
      state = "offline";
      message = null;
    } else if (err instanceof ServerError && err.code === AUTH_ERROR_CODES.deviceSignedOut) {
      state = "removed";
      message = "The owner removed this till from the shop online. Its sales stay on this computer.";
    } else if (err instanceof ServerError && err.code === AUTH_ERROR_CODES.shopStopped) {
      // The rounds go on, so it sends again by itself once the shop is open.
      state = "paused";
      message = err.message;
    } else {
      state = "problem";
      message = err instanceof Error ? err.message : String(err);
    }
    failure = state;
  }

  /** A round went through. */
  function synced() {
    failure = null;
    // On the server's clock, so the check above can tell when this computer's clock goes back.
    lastSyncedAt = now();
    if (Math.abs(lastSyncedAt - (connection!.lastSyncedAt ?? 0)) < REMEMBER_SYNC_MS) return;
    connection = { ...connection!, lastSyncedAt };
    writeConnection(connection);
  }

  async function round(): Promise<void> {
    if (!connection || state === "removed") return;
    if (connection.joiningDeviceId) return join();
    state = "syncing";
    try {
      const { pulled } = await syncNow(db, send);
      if (pulled) {
        received++;
        await hooks.onReceived();
      }
      if (connection.uploadTotal && waitingCount(db) === 0) await checkFirstUpload();
      if (state === "syncing") {
        state = "synced";
        message = null;
      }
      synced();
    } catch (err) {
      failed(err);
    }
  }

  /** The first upload is done when the server holds exactly this shop. */
  async function checkFirstUpload() {
    const differences = await differencesOnline(db, send);
    if (!differences.length) {
      failedChecks = 0;
      connection = { ...connection!, uploadTotal: undefined };
      writeConnection(connection);
      return;
    }
    if (++failedChecks < CHECKS_BEFORE_MISMATCH) return;
    state = "problem";
    message = `The shop online doesn't match this computer (${differences.slice(0, 3).join("; ")}). Nothing is lost: keep working and contact support.`;
  }

  /** "Put online again" (stopped, or removed by the owner): the same till gets a new token and sync carries on. */
  async function reconnect(input: GoOnlineInput, deviceId: string): Promise<SyncStatus> {
    const { deviceToken } = await post<{ deviceToken: string }>(AUTH_PATHS.reconnect, {
      login: String(input.login),
      password: String(input.password),
      deviceId,
    });
    connection = { token: deviceToken, uploadTotal: stopped?.uploadTotal ?? connection?.uploadTotal };
    writeConnection(connection);
    fs.rmSync(stoppedPath(), { force: true });
    stopped = null;
    state = "syncing";
    message = null;
    void runOnce();
    return status();
  }

  /** One round now, or the one already running. */
  function runOnce(): Promise<void> {
    running ??= round().finally(() => (running = null));
    return running;
  }

  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      await runOnce();
      schedule();
    }, EVERY_MS);
  }

  /** A new till downloads the shop (resumable: the saved token is reused after a restart). */
  /** Redeems a one-time code for this computer, then downloads the shop. */
  async function pairWith(code: string, deviceName: string): Promise<void> {
    const paired = await post<{ deviceToken: string; device: { id: string } }>(AUTH_PATHS.pair, { code, deviceName });
    connection = { token: paired.deviceToken, joiningDeviceId: paired.device.id };
    writeConnection(connection);
    await join();
  }

  async function join(): Promise<void> {
    const deviceId = connection!.joiningDeviceId!;
    state = "syncing";
    try {
      await bootstrap(db, send, deviceId, 500, (done, total) => (download = { done, total }));
      connection = { ...connection!, joiningDeviceId: undefined };
      writeConnection(connection);
      download = null;
      state = "synced";
      message = null;
      synced();
      await hooks.onJoined(deviceId);
    } catch (err) {
      failed(err);
      throw err;
    }
  }

  return {
    status,

    /** Starts the background sync (and resumes an interrupted download). */
    start() {
      if (connection) void runOnce().catch(() => undefined);
      schedule();
    },

    async syncNow(): Promise<SyncStatus> {
      if (state === "removed") return status();
      await runOnce().catch(() => undefined);
      return status();
    },

    /**
     * The owner puts a shop that worked offline online: a backup first, then the online login and
     * the shop's first rows, then every row queued once for the background upload.
     */
    async goOnline(input: GoOnlineInput, owner: SafeUser, deviceId: string): Promise<SyncStatus> {
      if (owner.role !== "owner") throw new Error("Only the shop's owner can put it online.");
      if (!String(input.login ?? "").trim() || !String(input.password ?? ""))
        throw new Error("Enter a phone number or email, and a password.");
      if (stopped || state === "removed") return reconnect(input, deviceId);
      if (connection) throw new Error("This shop is already online.");
      await backupInto(sqlite, "pre-online");
      const { deviceToken } = await post<GoOnlineResponse>(AUTH_PATHS.goOnline, {
        login: String(input.login),
        password: String(input.password),
        rows: goOnlineRows(db, deviceId, owner.id),
      });
      // Saved first: from here this computer is the shop's till online, even if it closes now.
      connection = { token: deviceToken, uploadTotal: 1 };
      writeConnection(connection);
      connection = { ...connection, uploadTotal: startFirstUpload(db) };
      writeConnection(connection);
      state = "syncing";
      message = null;
      void runOnce();
      return status();
    },

    /**
     * "Stop being online": this computer forgets its link and the server ends its token (when it can
     * be reached). Everything stays here, changes not sent yet included; "Put online again" sends them.
     */
    async stop(owner: SafeUser): Promise<SyncStatus> {
      if (owner.role !== "owner") throw new Error("Only the shop's owner can do this.");
      if (!connection || connection.joiningDeviceId) throw new Error("This computer isn't online.");
      await running;
      await post(AUTH_PATHS.signOut, {}, bearer(connection.token)).catch(() => undefined);
      stopped = { at: Date.now(), uploadTotal: connection.uploadTotal };
      fs.writeFileSync(stoppedPath(), JSON.stringify(stopped), { mode: 0o600 });
      fs.rmSync(connectionPath(), { force: true });
      connection = null;
      state = "synced";
      message = null;
      return status();
    },

    /** A new computer joins a shop that is online: with the owner's code, or the owner's login and the branch. */
    async join(input: JoinShopInput): Promise<JoinShopResult> {
      if (connection) throw new Error("This computer is already joined to a shop.");
      let code = "code" in input ? String(input.code ?? "") : "";
      if (!("code" in input)) {
        // Signed in with the owner's login: the server hands out the code itself.
        const answer = await post<ConnectResponse>(AUTH_PATHS.connect, {
          login: input.login,
          password: input.password,
          branchId: input.branchId,
        });
        if ("branches" in answer) return { branches: answer.branches };
        code = answer.code;
      }
      await pairWith(code, String(input.deviceName ?? ""));
      return { joined: true };
    },

    /** "Scan with your phone": a link for the QR code; this computer keeps the secret that collects the result. */
    async startLink(): Promise<LinkCode> {
      if (connection) throw new Error("This computer is already joined to a shop.");
      const started = await post<LinkStart>(AUTH_PATHS.links, {});
      link = { id: started.id, secret: started.secret };
      return { url: started.url, expiresAt: started.expiresAt };
    },

    /** Asked every couple of seconds while the QR code shows; once the phone approves, this computer joins. */
    checkLink(): Promise<LinkStatus> {
      checking ??= (async (): Promise<LinkStatus> => {
        if (connection) throw new Error("This computer is already joined to a shop.");
        if (!link) return { expired: true };
        const answer = await post<LinkCheck>(AUTH_PATHS.linkCheck, link);
        if ("waiting" in answer) return answer;
        link = null;
        if ("expired" in answer) return answer;
        await pairWith(answer.code, answer.deviceName);
        return { joined: true };
      })().finally(() => (checking = null));
      return checking;
    },

    /**
     * The owner adds a till at a branch: their PIN opens a short session on the server (a device
     * token alone can't create codes), which makes the code and is closed again.
     */
    async createPairingCode(input: PairingCodeInput, user: SafeUser): Promise<PairingCode> {
      if (!connection || connection.joiningDeviceId) throw new Error("Put the shop online first.");
      const login = await request(
        `${API_PATH_PREFIX}${API_CHANNELS.usersVerifyPin}`,
        { args: [{ userId: user.id, pin: String(input.pin ?? "") }] },
        bearer(connection.token),
      );
      const verified = (await login.json().catch(() => ({}))) as { result?: unknown; error?: string };
      if (!login.ok) throw new ServerError(verified.error ?? "The server didn't accept the PIN.", login.status);
      const session = login.headers.get(SESSION_HEADER);
      if (!verified.result || !session) throw new Error("That PIN isn't right.");
      const headers = { ...bearer(connection.token), [SESSION_HEADER]: session };
      try {
        return await post<PairingCode>(
          AUTH_PATHS.pairingCodes,
          { branchId: String(input.branchId), pin: String(input.pin) },
          headers,
        );
      } finally {
        // Ends only this session (/auth/sign-out would sign the whole till out).
        await request(`${API_PATH_PREFIX}${API_CHANNELS.authLogout}`, { args: [] }, headers).catch(() => undefined);
      }
    },

    /** Where the shop stands with us; null on a computer that works on its own. */
    async standing(): Promise<ShopStanding | null> {
      if (!connection || connection.joiningDeviceId || state === "removed") return null;
      return post<ShopStanding>(AUTH_PATHS.standing, {}, bearer(connection.token));
    },

    /** The shop's tills too old for batches; none on a computer that works on its own. */
    async oldTillsForBatches(): Promise<string[]> {
      if (!connection || connection.joiningDeviceId || state === "removed") return [];
      return post<string[]>(AUTH_PATHS.oldTills, {}, bearer(connection.token));
    },

    /** A phone as this till's wireless scanner: the server relays its codes (apps/server/src/phone-scanner.ts). */
    startPhoneScanner(): Promise<ScannerSession> {
      return post<ScannerSession>(SCANNER_PATHS.start, {}, onlineAuth());
    },
    receivePhoneScans(id: string): Promise<ScannerReceive> {
      return post<ScannerReceive>(SCANNER_PATHS.receive, { id: String(id) }, onlineAuth());
    },
    async stopPhoneScanner(id: string): Promise<void> {
      await post(SCANNER_PATHS.stop, { id: String(id) }, onlineAuth());
    },
  };

  /** This till's device token, for calls that only work while the shop is online. */
  function onlineAuth() {
    if (!connection || connection.joiningDeviceId) throw new Error("Put the shop online first.");
    return bearer(connection.token);
  }
}

export type Sync = ReturnType<typeof createSync>;
