import path from "node:path";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import { ZodError } from "zod";
import { eq } from "drizzle-orm";
import { devices } from "@business-suite/db/schema-mysql";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import {
  getBusinessContext,
  PermissionDeniedError,
  PinLockedError,
  type CompleteOnboardingInput,
  type Db,
  type FbrServices,
} from "@business-suite/core";
import {
  API_CHANNELS,
  API_PATH_PREFIX,
  APP_VERSION_HEADER,
  AUTH_ERROR_CODES,
  AUTH_PATHS,
  SCANNER_PATHS,
  BATCHES_APP_VERSION,
  SESSION_HEADER,
  type ChannelName,
} from "@business-suite/api";
import { oldTills } from "./old-tills";
import { createService, type PlatformHandlers, type Session } from "@business-suite/api/service";
import {
  SYNC_PATHS,
  goOnlineRequestSchema,
  pullRequestSchema,
  pushRequestSchema,
  snapshotRequestSchema,
} from "@business-suite/sync";
import {
  applyPush,
  currentStatus,
  fingerprintOf,
  readChanges,
  readSnapshot,
  recordPushProblem,
  SyncRefusedError,
  type SyncDevice,
} from "@business-suite/sync/server";
import { settleSameWork } from "@business-suite/sync/same-work";
import {
  AuthError,
  assertOpen,
  authenticate,
  createPairingCode,
  connectTill,
  reconnectTill,
  startLink,
  checkLink,
  approveLink,
  endSession,
  listDevices,
  pairDevice,
  revokeDevice,
  signIn,
  signOutDevice,
  signUp,
  goOnline,
  replacePinWithPassword,
  startPinSession,
  type Caller,
} from "./auth";
import { AdminError } from "./admin/auth";
import { addAdminPanel, type AdminPanelOptions } from "./admin/routes";
import { createPhoneScanner } from "./phone-scanner";
import { readPasswordLink, readShopInvite, resetPassword } from "./shops/owner-links";
import { readSettings, readStanding } from "./shops/standing";

/**
 * The server (plans/research/server-auth.md): the same API as the desktop, over HTTPS.
 * - POST /auth/sign-up | /auth/sign-in | /auth/pair: the only calls without a device token.
 * - POST /api/<channel> { args }: every screen call, through the shared service.
 * - POST /sync/*: a till's push, pull and first download (plans/research/sync-engine.md); the
 *   device token alone, since a till syncs whether or not anyone is logged in.
 * - POST /admin-api/*, /admin/: our own team's panel (admin/routes.ts), with its own sign-in.
 * - POST /scanner/*: a phone as a till's wireless scanner (phone-scanner.ts); /scanner/push needs only the QR code's key.
 * - Headers: `authorization: Bearer <device token>`, `x-session-token: <session token>`; a PIN
 *   login answers with a new `x-session-token`.
 */

export interface ServerOptions {
  db: MysqlDbClient;
  /** Requests per minute per IP for sign-up, sign-in and pairing. */
  authRateLimit?: number;
  /** Requests per minute per device for the API. */
  apiRateLimit?: number;
  /** Trust X-Forwarded-For from this proxy setup (Fastify's trustProxy). */
  trustProxy?: boolean | string;
  /** Where the web app is, for the QR code a new computer shows ("Scan with your phone"). */
  webUrl?: string;
  /** The built web app (apps/web/dist) to serve at "/", so the page and the API share one address. */
  webRoot?: string;
  logger?: boolean;
  /** Our team's Admin panel, and trials for new shops. Without it every shop just works, as before the panel. */
  admin?: Omit<AdminPanelOptions, "webUrl">;
  /** FBR Digital Invoicing (keys, calls to FBR, its lists); without it the FBR calls are refused. */
  fbr?: FbrServices;
}

const CHANNEL_BY_VALUE = new Map(Object.entries(API_CHANNELS).map(([name, value]) => [value as string, name as ChannelName]));

/** Calls that belong to the desktop app (files, printers, backups). The web app gets its own versions (task 7). */
const notOnTheWeb = () => {
  throw new AuthError("This isn't available in the browser.", 400);
};
const SERVER_PLATFORM: PlatformHandlers<FastifyRequest> = {
  // A shop is created online by signing up (it needs a login), not by the desktop's first-run wizard.
  onboardingComplete: notOnTheWeb,
  imagesPick: notOnTheWeb,
  documentSavePdf: notOnTheWeb,
  shellOpenExternal: notOnTheWeb,
  settingsBackupNow: notOnTheWeb,
  settingsRestoreBackup: notOnTheWeb,
  settingsBackupStatus: notOnTheWeb,
  settingsOpenBackupsFolder: notOnTheWeb,
  appUpdateStatus: notOnTheWeb,
  appUpdateInstall: notOnTheWeb,
  devicesListPrinters: notOnTheWeb,
  devicesGetSettings: notOnTheWeb,
  devicesSaveSettings: notOnTheWeb,
  devicesPrint: notOnTheWeb,
  devicesOpenDrawer: notOnTheWeb,
  shopStanding: notOnTheWeb,
  // A till's link to the server; the browser answers these itself (it is always online).
  syncStatus: notOnTheWeb,
  syncNow: notOnTheWeb,
  syncGoOnline: notOnTheWeb,
  syncStop: notOnTheWeb,
  syncJoin: notOnTheWeb,
  syncCreatePairingCode: notOnTheWeb,
  syncLinkStart: notOnTheWeb,
  syncLinkCheck: notOnTheWeb,
  syncLinkApprove: notOnTheWeb,
  // The browser talks to /scanner/* itself (apps/web browser-platform), like the till's other links to the server.
  scannerStart: notOnTheWeb,
  scannerReceive: notOnTheWeb,
  scannerStop: notOnTheWeb,
  scannerPush: notOnTheWeb,
};

function bearer(request: FastifyRequest): string | undefined {
  const header = request.headers.authorization;
  return header?.startsWith("Bearer ") ? header.slice(7).trim() || undefined : undefined;
}

const sessionToken = (request: FastifyRequest) => {
  const value = request.headers[SESSION_HEADER];
  return typeof value === "string" && value ? value : undefined;
};

const appVersion = (request: FastifyRequest) => {
  const value = request.headers[APP_VERSION_HEADER];
  return typeof value === "string" && /^\d{1,4}(\.\d{1,4}){2}$/.test(value) ? value : null;
};

/** Errors a shopkeeper should read (rules, validation, refusals) keep their message; anything else is a bug and stays private. */
function sendError(reply: FastifyReply, request: FastifyRequest, error: unknown) {
  if (error instanceof AuthError || error instanceof AdminError)
    return reply.status(error.status).send({ error: error.message, code: error.code });
  if (error instanceof PermissionDeniedError) {
    return reply
      .status(403)
      .send({ error: error.message, code: error.permission === "login" ? AUTH_ERROR_CODES.loginNeeded : undefined });
  }
  if (error instanceof PinLockedError) return reply.status(423).send({ error: error.message });
  if (error instanceof SyncRefusedError) return reply.status(400).send({ error: error.message });
  // Zod's issues travel as JSON, exactly as over IPC: the screens turn them into a sentence.
  if (error instanceof ZodError) return reply.status(400).send({ error: error.message });
  const status = (error as { statusCode?: number }).statusCode;
  if (status === 429) return reply.status(429).send({ error: "Too many attempts. Wait a minute and try again." });
  if (status && status >= 400 && status < 500) return reply.status(status).send({ error: "That request isn't valid." });
  // Core's business rules throw plain Errors with a message for the user; driver and runtime errors aren't plain.
  if (error instanceof Error && error.constructor === Error && !("code" in error) && !("sqlMessage" in error)) {
    return reply.status(400).send({ error: error.message });
  }
  request.log.error(error);
  return reply.status(500).send({ error: "Something went wrong on the server. Try again." });
}

export async function buildServer(options: ServerOptions): Promise<FastifyInstance> {
  const { db } = options;
  const webUrl = (options.webUrl ?? "http://localhost:5180").replace(/\/+$/, "");
  const app = Fastify({ logger: options.logger ?? false, trustProxy: options.trustProxy ?? false, bodyLimit: 10 * 1024 * 1024 });
  const service = createService<FastifyRequest>(db as unknown as Db, SERVER_PLATFORM, {
    fbr: options.fbr,
    oldTillsForBatches: (businessId) => oldTills(db, businessId, BATCHES_APP_VERSION),
  });

  await app.register(rateLimit, { global: false });
  app.setErrorHandler((error, request, reply) => sendError(reply, request, error));

  const authLimit = { rateLimit: { max: options.authRateLimit ?? 10, timeWindow: "1 minute" } };

  /** The device (and user) behind a request, whether or not the shop is stopped. */
  async function anyCaller(request: FastifyRequest): Promise<Caller> {
    const found = await authenticate(db, bearer(request), sessionToken(request), Date.now(), appVersion(request));
    if (!found)
      throw new AuthError("This device isn't signed in. Sign in or pair it again.", 401, AUTH_ERROR_CODES.deviceSignedOut);
    return found;
  }
  /** The same, for a shop that may use us now: everything but its own standing and signing out. */
  async function caller(request: FastifyRequest): Promise<Caller> {
    const found = await anyCaller(request);
    await assertOpen(db, found.businessId);
    return found;
  }

  app.get("/health", async () => ({ ok: true }));

  if (options.webRoot)
    await app.register(fastifyStatic, {
      root: options.webRoot,
      wildcard: false, // one route per built file; the app's own pages are hash routes under "/"
      // File names under assets/ change with their content, so they can be kept; the rest (index.html, sw.js) is checked each time.
      setHeaders: (reply, filePath) =>
        reply.header(
          "cache-control",
          filePath.includes(`${path.sep}assets${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache",
        ),
    });

  if (options.admin) await addAdminPanel(app, db, { ...options.admin, webUrl });

  app.post<{
    Body: {
      login?: unknown;
      password?: unknown;
      onboarding?: CompleteOnboardingInput;
      deviceName?: unknown;
      invite?: unknown;
    };
  }>(AUTH_PATHS.signUp, { config: authLimit }, async (request) => {
    const body = request.body ?? {};
    if (!body.onboarding || typeof body.onboarding !== "object") throw new AuthError("Tell us about the shop first.", 400);
    return signUp(db, { ...body, login: body.login, password: body.password, onboarding: body.onboarding }, !!options.admin);
  });

  app.post<{ Body: { login?: unknown; password?: unknown; deviceName?: unknown } }>(
    AUTH_PATHS.signIn,
    { config: authLimit },
    async (request) => {
      const existing = await authenticate(db, bearer(request), undefined);
      return signIn(db, request.body ?? {}, existing);
    },
  );

  app.post<{ Body: { code?: unknown; deviceName?: unknown } }>(AUTH_PATHS.pair, { config: authLimit }, async (request) =>
    pairDevice(db, request.body ?? {}),
  );

  app.post(AUTH_PATHS.signOut, async (request) => {
    await signOutDevice(db, await anyCaller(request));
    return { ok: true };
  });
  app.post(AUTH_PATHS.standing, async (request) => readStanding(db, (await anyCaller(request)).businessId));
  app.post(AUTH_PATHS.oldTills, async (request) => oldTills(db, (await caller(request)).businessId, BATCHES_APP_VERSION));
  app.post(AUTH_PATHS.contact, { config: authLimit }, async () => ({ whatsApp: (await readSettings(db)).whatsApp }));
  app.post<{ Body: { token?: unknown } }>(AUTH_PATHS.passwordLink, { config: authLimit }, async (request) =>
    readPasswordLink(db, request.body?.token),
  );
  app.post<{ Body: { token?: unknown; password?: unknown } }>(
    AUTH_PATHS.passwordReset,
    { config: authLimit },
    async (request) => {
      await resetPassword(db, request.body ?? {});
      return { ok: true };
    },
  );
  app.post<{ Body: { token?: unknown } }>(AUTH_PATHS.invite, { config: authLimit }, async (request) =>
    readShopInvite(db, request.body?.token),
  );
  app.post<{ Body: { userId?: unknown; password?: unknown; newPin?: unknown } }>(
    AUTH_PATHS.ownerPin,
    { config: authLimit },
    async (request) => replacePinWithPassword(db, await caller(request), request.body ?? {}),
  );
  app.post<{ Body: { branchId?: unknown; pin?: unknown } }>(AUTH_PATHS.pairingCodes, async (request) =>
    createPairingCode(db, await caller(request), request.body ?? {}),
  );
  app.get("/auth/devices", async (request) => listDevices(db, await caller(request)));
  app.post<{ Params: { id: string } }>("/auth/devices/:id/revoke", async (request) => {
    await revokeDevice(db, await caller(request), request.params.id);
    return { ok: true };
  });

  const perDevice = {
    rateLimit: {
      max: options.apiRateLimit ?? 600,
      timeWindow: "1 minute",
      keyGenerator: (request: FastifyRequest) => bearer(request) ?? request.ip,
    },
  };

  async function syncDevice(request: FastifyRequest): Promise<SyncDevice> {
    const who = await caller(request);
    return { businessId: who.businessId, deviceId: who.device.id, deviceCode: who.device.code };
  }

  app.post(SYNC_PATHS.push, { config: perDevice }, async (request) => {
    const device = await syncDevice(request);
    try {
      return await applyPush(db, device, pushRequestSchema.parse(request.body));
    } catch (err) {
      // Only our own words or an error code: a database message can hold the shop's data.
      const problem =
        err instanceof SyncRefusedError ? err.message : `Server error (${(err as { code?: string }).code ?? "unknown"})`;
      const text = err instanceof ZodError ? "The till sent data the server can't read." : problem;
      await recordPushProblem(db, device, text).catch((e) => request.log.error(e));
      throw err;
    }
  });
  app.post(SYNC_PATHS.pull, { config: perDevice }, async (request) => {
    const { limit, ...cursor } = pullRequestSchema.parse(request.body ?? {});
    const device = await syncDevice(request);
    // Not settled now, it is tried again at the next pull; the till still gets its changes.
    await settleSameWork(db, device).catch((err) => request.log.error(err));
    return readChanges(db, device, cursor, limit);
  });
  app.post(SYNC_PATHS.status, { config: perDevice }, async (request) => currentStatus(db, await syncDevice(request)));
  app.post(SYNC_PATHS.check, { config: perDevice }, async (request) => ({
    fingerprint: await fingerprintOf(db, (await syncDevice(request)).businessId),
  }));
  app.post<{ Body: { login?: unknown; password?: unknown; branchId?: unknown } }>(
    AUTH_PATHS.connect,
    { config: authLimit },
    async (request) => connectTill(db, request.body ?? {}),
  );
  app.post<{ Body: { login?: unknown; password?: unknown; deviceId?: unknown } }>(
    AUTH_PATHS.reconnect,
    { config: authLimit },
    async (request) => reconnectTill(db, request.body ?? {}),
  );

  // "Scan with your phone": the computer polls every couple of seconds while the QR code is shown.
  const linkLimit = { rateLimit: { max: options.authRateLimit ? options.authRateLimit * 6 : 60, timeWindow: "1 minute" } };
  app.post(AUTH_PATHS.links, { config: authLimit }, async () => startLink(db, webUrl));
  app.post<{ Body: { id?: unknown; secret?: unknown } }>(AUTH_PATHS.linkCheck, { config: linkLimit }, async (request) =>
    checkLink(db, request.body ?? {}),
  );
  app.post<{ Body: { id?: unknown; branchId?: unknown; deviceName?: unknown; pin?: unknown } }>(
    AUTH_PATHS.linkApprove,
    async (request) => {
      await approveLink(db, await caller(request), request.body ?? {});
      return { ok: true };
    },
  );
  // A phone as a till's wireless scanner. The phone sends a code per scan (one shop counter: a few a second at most).
  const scanner = createPhoneScanner({ webUrl });
  const scannerTill = async (request: FastifyRequest) => {
    const who = await caller(request);
    return { businessId: who.businessId, deviceId: who.device.id };
  };
  app.post(SCANNER_PATHS.start, { config: perDevice }, async (request) => {
    const till = await scannerTill(request);
    const [device] = await db.select({ name: devices.name }).from(devices).where(eq(devices.id, till.deviceId)).limit(1);
    return scanner.start(till, device?.name ?? "Till");
  });
  app.post<{ Body: { id?: unknown } }>(SCANNER_PATHS.receive, { config: perDevice }, async (request) =>
    scanner.receive(await scannerTill(request), request.body?.id),
  );
  app.post<{ Body: { id?: unknown } }>(SCANNER_PATHS.stop, async (request) => {
    scanner.stop(await scannerTill(request), request.body?.id);
    return { ok: true };
  });
  app.post<{ Body: { link?: unknown; code?: unknown } }>(
    SCANNER_PATHS.push,
    { config: { rateLimit: { max: 300, timeWindow: "1 minute" } } },
    async (request) => scanner.push(request.body ?? {}),
  );

  app.post(AUTH_PATHS.goOnline, { config: authLimit }, async (request) =>
    goOnline(db, goOnlineRequestSchema.parse(request.body ?? {}), !!options.admin),
  );
  app.post(SYNC_PATHS.snapshot, { config: perDevice }, async (request) => {
    const { table, afterId, limit } = snapshotRequestSchema.parse(request.body ?? {});
    return readSnapshot(db, (await syncDevice(request)).businessId, table, afterId, limit);
  });

  app.post<{ Params: { channel: string }; Body: { args?: unknown } }>(
    `${API_PATH_PREFIX}:channel`,
    { config: perDevice },
    async (request, reply) => {
      const channel = CHANNEL_BY_VALUE.get(request.params.channel);
      if (!channel) throw new AuthError("No such call.", 400);
      const args = request.body?.args ?? [];
      if (!Array.isArray(args)) throw new AuthError("That request isn't valid.", 400);

      const who = await caller(request);
      // The business comes from the device, never from the request: a device can only reach its own shop.
      // A browser works at the logged-in person's branch; a till at its own.
      const workingBranch = who.device.browser ? who.user?.branchId : null;
      const context = await getBusinessContext(db as unknown as Db, who.businessId, who.device.id, workingBranch);
      const session: Session = { context, user: who.user, device: who.device };
      const result = await service.call(channel, session, request, args);

      // A PIN login starts a session on this device; logging out ends it.
      if (session.user?.id !== who.user?.id) {
        if (who.sessionHash) await endSession(db, who.sessionHash);
        if (session.user) reply.header(SESSION_HEADER, await startPinSession(db, who, session.user));
      }
      return { result: result ?? null };
    },
  );

  return app;
}
