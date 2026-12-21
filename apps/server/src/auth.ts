import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { branches, devices, users } from "@business-suite/db/schema-mysql";
import type { Device, User } from "@business-suite/db";
import { ownerLogins, deviceTokens, authSessions, pairingCodes, linkRequests } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import {
  completeOnboarding,
  createDevice,
  findBranch,
  getBusinessContext,
  hashPassword,
  verifyPassword,
  verifyUserPin,
  recordAudit,
  replaceOwnerPin,
  toSafeUser,
  withTransaction,
  assertPermission,
  type AppContext,
  type CompleteOnboardingInput,
  type Db,
  type SafeUser,
  parseLogin,
  passwordSchema,
  type Login,
} from "@business-suite/core";
import {
  AUTH_ERROR_CODES,
  type AuthErrorCode,
  type ConnectResponse,
  type Credentials,
  type LinkCheck,
  type LinkStart,
} from "@business-suite/api";
import { seedBusiness } from "@business-suite/sync/server";
import type { GoOnlineRequest, GoOnlineResponse } from "@business-suite/sync";
import { findLink, useUpLink } from "./one-time-links";
import { isStopped, openTrial } from "./shops/standing";
import { lockedUntilAfter, waitText } from "./lockout";
import { hashToken, newPairingCode, newToken, normalizePairingCode } from "./tokens";

/**
 * Sign-up, sign-in, device pairing and sessions (plans/research/server-auth.md). Every request
 * is authenticated by its device token, which fixes the business; a session token adds the
 * signed-in user. Only hashes of tokens and codes are stored.
 */

export const SESSION_IDLE_MS = 12 * 60 * 60_000;
export const SESSION_MAX_MS = 7 * 24 * 60 * 60_000;
export const PAIRING_CODE_TTL_MS = 10 * 60_000;
/** A session's idle clock is refreshed at most this often (not a write per request). */
const TOUCH_EVERY_MS = 60_000;

/** A refusal the client should show as is, with its HTTP status. */
export class AuthError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 401 | 403 | 409 | 423 = 401,
    /** Set when the client must act on it (sign in again), not just show it. */
    public readonly code?: AuthErrorCode,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

const WRONG_LOGIN = "That login and password don't match.";

const STOPPED = "Your shop's online use is paused. Pay to open it again. Nothing is lost.";

/**
 * Refuses a shop that is stopped (not paid). If that can't be found out, the shop keeps working: a
 * fault of ours must never close a shop.
 */
export async function assertOpen(db: MysqlDbClient, businessId: string): Promise<void> {
  const stopped = await isStopped(db, businessId).catch((error: unknown) => {
    console.error("Couldn't check whether the shop is stopped:", error);
    return false;
  });
  if (stopped) throw new AuthError(STOPPED, 403, AUTH_ERROR_CODES.shopStopped);
}

/** What an authenticated request carries. */
export interface Caller {
  /** `browser`: signed in from a browser, where staff of any branch log in (at their own branch). */
  device: { id: string; code: string; browser: boolean };
  businessId: string;
  user: SafeUser | null;
  /** Hash of the session token, when a user is signed in. */
  sessionHash: string | null;
}

const asCore = (db: MysqlDbClient) => db as unknown as Db;
const deviceView = (d: Device) => ({ id: d.id, code: d.code, name: d.name });

export function loginOrThrow(input: unknown): Login {
  const login = parseLogin(input);
  if (!login) throw new AuthError("Enter a mobile number (03xx xxxxxxx) or an email address.", 400);
  return login;
}

export function passwordOrThrow(input: unknown): string {
  const parsed = passwordSchema.safeParse(input);
  if (!parsed.success) throw new AuthError(parsed.error.issues[0]!.message, 400);
  return parsed.data;
}

export const loginWhere = (login: Login) =>
  login.email ? eq(ownerLogins.email, login.email) : eq(ownerLogins.phone, login.phone!);

async function contextOf(db: MysqlDbClient, businessId: string, deviceId: string): Promise<AppContext> {
  const context = await getBusinessContext(asCore(db), businessId, deviceId);
  if (!context) throw new AuthError("This business isn't set up.", 403);
  return context;
}

/** A browser signs in with the shop's login; a till is paired or put the shop online. */
async function issueDeviceToken(tx: MysqlDbClient, device: Device, kind: "till" | "browser"): Promise<string> {
  const token = newToken();
  await tx
    .insert(deviceTokens)
    .values({ tokenHash: hashToken(token), deviceId: device.id, businessId: device.businessId, browser: kind === "browser" });
  return token;
}

async function startSession(
  tx: MysqlDbClient,
  device: { id: string; businessId: string },
  userId: string,
  now = Date.now(),
): Promise<string> {
  const token = newToken();
  await tx.insert(authSessions).values({
    tokenHash: hashToken(token),
    businessId: device.businessId,
    deviceId: device.id,
    userId,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: now + SESSION_MAX_MS,
  });
  return token;
}

export async function audit(db: MysqlDbClient, entry: Parameters<typeof recordAudit>[1]) {
  try {
    await recordAudit(asCore(db), entry);
  } catch (err) {
    console.error("Activity log write failed:", err);
  }
}

/** A new shop on the server: the business (same setup as the desktop), the owner's login, and this browser as its first device. */
export async function signUp(
  db: MysqlDbClient,
  input: { login: unknown; password: unknown; onboarding: CompleteOnboardingInput; deviceName?: unknown; invite?: unknown },
  onTrial = false,
): Promise<Credentials> {
  const login = loginOrThrow(input.login);
  const passwordHash = await hashPassword(passwordOrThrow(input.password));
  if ((await db.select({ id: ownerLogins.id }).from(ownerLogins).where(loginWhere(login)).limit(1)).length) {
    throw new AuthError("An account with this login already exists. Sign in instead.", 409);
  }

  const created = await withTransaction(asCore(db), async (coreTx) => {
    const tx = coreTx as unknown as MysqlDbClient;
    const { context, owner } = await completeOnboarding(coreTx, input.onboarding);
    const device = await createDevice(coreTx, {
      businessId: context.business.id,
      name: deviceName(input.deviceName, "Web browser"),
    });
    await tx.insert(ownerLogins).values({ businessId: context.business.id, userId: owner.id, ...login, passwordHash });
    if (onTrial) await openTrial(tx, context.business.id);
    // From our team's link: it has done its work. (An old link doesn't stop anyone from signing up.)
    const invite = await findLink(tx, "shopInvite", input.invite, { lock: true });
    if (invite) await useUpLink(tx, invite.id);
    return {
      context,
      owner,
      device,
      deviceToken: await issueDeviceToken(tx, device, "browser"),
      sessionToken: await startSession(tx, device, owner.id),
    };
  }).catch((err: unknown) => {
    // Two sign-ups with the same login at once: the unique index decides.
    if ((err as { code?: string }).code === "ER_DUP_ENTRY")
      throw new AuthError("An account with this login already exists. Sign in instead.", 409);
    throw err;
  });

  await audit(db, {
    businessId: created.context.business.id,
    actor: { id: created.owner.id, name: created.owner.name },
    deviceCode: created.device.code,
    action: "business.create",
    entityType: "business",
    entityId: created.context.business.id,
    summary: `Set up ${created.context.business.name} online`,
  });
  return {
    deviceToken: created.deviceToken,
    sessionToken: created.sessionToken,
    device: deviceView(created.device),
    context: created.context,
    user: created.owner,
  };
}

/**
 * A shop that worked offline goes online (plans/research/sync-engine.md, B5). The till sends its
 * business, branches, its own device row and the owner; they are written with their ids, the
 * owner gets this login and the till its device token. The rest of the shop follows by push.
 */
export async function goOnline(db: MysqlDbClient, input: GoOnlineRequest, onTrial = false): Promise<GoOnlineResponse> {
  const login = loginOrThrow(input.login);
  const passwordHash = await hashPassword(passwordOrThrow(input.password));
  const one = (table: string) => {
    const rows = input.rows.filter((r) => r.table === table);
    if (rows.length !== 1) throw new AuthError("The shop's details didn't arrive. Try again.", 400);
    return rows[0]!.data;
  };
  const business = one("businesses");
  const device = one("devices");
  const owner = one("users");
  const businessId = String(business.id);
  if (owner.role !== "owner" || input.rows.some((r) => r.table !== "businesses" && r.data.business_id !== businessId)) {
    throw new AuthError("Only the shop's owner can put it online.", 400);
  }
  const [taken] = await db.select({ businessId: ownerLogins.businessId }).from(ownerLogins).where(loginWhere(login)).limit(1);
  // This shop's own login: its backup was opened on a new computer, which goes on as the same till.
  if (taken?.businessId === businessId) return reconnectTill(db, { ...input, deviceId: device.id });
  if (taken) throw new AuthError("An account with this login already exists. Use another phone number or email.", 409);
  const order = ["businesses", "branches", "devices", "users"];
  const rows = [...input.rows].sort((a, b) => order.indexOf(a.table) - order.indexOf(b.table));
  const sync = { businessId, deviceId: String(device.id), deviceCode: String(device.code) };
  const deviceToken = await seedBusiness(db, sync, rows, async (tx) => {
    await tx.insert(ownerLogins).values({ businessId, userId: String(owner.id), ...login, passwordHash });
    if (onTrial) await openTrial(tx, businessId);
    const [till] = await tx.select().from(devices).where(eq(devices.id, sync.deviceId));
    return issueDeviceToken(tx, till as Device, "till");
  }).catch((err: unknown) => {
    if ((err as { code?: string }).code === "ER_DUP_ENTRY")
      throw new AuthError("An account with this login already exists. Use another phone number or email.", 409);
    throw err;
  });
  await audit(db, {
    businessId,
    actor: { id: String(owner.id), name: String(owner.name) },
    deviceCode: sync.deviceCode,
    action: "business.goOnline",
    entityType: "business",
    entityId: businessId,
    summary: `Put ${String(business.name)} online from till ${sync.deviceCode}`,
  });
  return { deviceToken };
}

/**
 * The owner signs in with their password. A browser or till that is already a device of the same
 * business keeps its device; otherwise it becomes a new one. Wrong login and wrong password look
 * the same; repeated wrong passwords lock the login for a growing time.
 */
export async function signIn(
  db: MysqlDbClient,
  input: { login?: unknown; password?: unknown; deviceName?: unknown },
  existing: Caller | null,
  now = Date.now(),
): Promise<Credentials> {
  const { record, owner } = await checkOwnerPassword(db, input, existing?.device.code, now);

  const result = await withTransaction(asCore(db), async (coreTx) => {
    const tx = coreTx as unknown as MysqlDbClient;
    await tx.update(ownerLogins).set({ failedAttempts: 0, lockedUntil: null }).where(eq(ownerLogins.id, record.id));
    const reuse = existing && existing.businessId === record.businessId;
    const device = reuse
      ? (await tx.select().from(devices).where(eq(devices.id, existing.device.id)).limit(1))[0]!
      : await createDevice(coreTx, { businessId: record.businessId, name: deviceName(input.deviceName, "Web browser") });
    return {
      device,
      deviceToken: reuse ? undefined : await issueDeviceToken(tx, device, "browser"),
      sessionToken: await startSession(tx, device, owner.id, now),
    };
  });

  await audit(db, {
    businessId: record.businessId,
    actor: { id: owner.id, name: owner.name },
    deviceCode: result.device.code,
    action: "auth.login",
    summary: `${owner.name} signed in with password`,
  });
  return {
    ...result,
    device: deviceView(result.device),
    context: await contextOf(db, record.businessId, result.device.id),
    user: toSafeUser(owner),
  };
}

/** The owner's login and password: signing in a browser or a new till. */
async function checkOwnerPassword(
  db: MysqlDbClient,
  input: { login?: unknown; password?: unknown },
  deviceCode: string | undefined,
  now: number,
) {
  const login = parseLogin(input.login);
  const password = String(input.password ?? "");
  const [record] = login ? await db.select().from(ownerLogins).where(loginWhere(login)).limit(1) : [];
  if (!record) {
    // Same work as a real check, so timing doesn't reveal which logins exist.
    await verifyPassword(password, await DUMMY_HASH);
    throw new AuthError(WRONG_LOGIN);
  }
  return { record, owner: await checkPassword(db, record, password, WRONG_LOGIN, deviceCode, now) };
}

/** The password of an owner's login, locked for a while after repeated wrong ones. */
async function checkPassword(
  db: MysqlDbClient,
  record: typeof ownerLogins.$inferSelect,
  password: string,
  wrong: string,
  deviceCode: string | undefined,
  now: number,
): Promise<User> {
  if (record.lockedUntil != null && record.lockedUntil > now) {
    throw new AuthError(`Too many wrong passwords. Try again in ${waitText(record.lockedUntil - now)}.`, 423);
  }

  const owner = (await db.select().from(users).where(eq(users.id, record.userId)).limit(1))[0];
  if (!owner || !(await verifyPassword(password, record.passwordHash))) {
    const lockedUntil = lockedUntilAfter(record.failedAttempts + 1, now);
    await db
      .update(ownerLogins)
      .set({ failedAttempts: sql`${ownerLogins.failedAttempts} + 1`, lockedUntil })
      .where(eq(ownerLogins.id, record.id));
    await audit(db, {
      businessId: record.businessId,
      actor: null,
      deviceCode,
      action: "auth.loginFailed",
      summary: "Wrong password for the owner's login",
    });
    if (lockedUntil != null) throw new AuthError(`Too many wrong passwords. Try again in ${waitText(lockedUntil - now)}.`, 423);
    throw new AuthError(wrong);
  }
  return owner;
}

/**
 * The web, "Forgot PIN" without a recovery code: the owner's online password sets a new PIN (it
 * opens the whole shop anyway), for whichever owner was chosen. It doesn't log in; the new recovery code comes back to be saved.
 */
export async function replacePinWithPassword(
  db: MysqlDbClient,
  caller: Caller,
  input: { userId?: unknown; password?: unknown; newPin?: unknown },
  now = Date.now(),
): Promise<{ recoveryCode: string }> {
  const [record] = await db.select().from(ownerLogins).where(eq(ownerLogins.businessId, caller.businessId)).limit(1);
  if (!record) throw new AuthError("This shop has no online login.", 400);
  await checkPassword(db, record, String(input.password ?? ""), "That password isn't right.", caller.device.code, now);
  const { user, recoveryCode } = await replaceOwnerPin(
    asCore(db),
    { businessId: caller.businessId },
    { userId: String(input.userId ?? ""), newPin: String(input.newPin ?? "") },
  );
  await db.update(ownerLogins).set({ failedAttempts: 0, lockedUntil: null }).where(eq(ownerLogins.id, record.id));
  await audit(db, {
    businessId: caller.businessId,
    actor: { id: user.id, name: user.name },
    deviceCode: caller.device.code,
    action: "auth.pinRecovered",
    entityType: "user",
    entityId: user.id,
    summary: `${user.name} set a new PIN with the online password`,
  });
  return { recoveryCode };
}

/**
 * The owner creates a one-time code to add a till at a branch (valid 10 minutes), confirmed with
 * their PIN (counts towards the PIN lockout), from a till or the browser alike.
 */
export async function createPairingCode(
  db: MysqlDbClient,
  caller: Caller,
  input: { branchId?: unknown; pin?: unknown } = {},
  now = Date.now(),
): Promise<{ code: string; expiresAt: number }> {
  await confirmManager(db, caller, input.pin, now);
  return issuePairingCode(
    db,
    { businessId: caller.businessId, user: caller.user!, deviceCode: caller.device.code },
    input.branchId,
    now,
  );
}

/** Adding a computer needs users.manage and the logged-in person's PIN typed again (a wrong one counts towards the lockout). */
async function confirmManager(db: MysqlDbClient, caller: Caller, pin: unknown, now: number): Promise<void> {
  assertPermission(caller.user, "users.manage");
  const typed = String(pin ?? "");
  const confirmed = /^\d{4,6}$/.test(typed) && (await verifyUserPin(asCore(db), { userId: caller.user!.id, pin: typed }, now));
  if (!confirmed) throw new AuthError("That PIN isn't right.", 400);
}

/** A one-time code (10 minutes) for a new till at an open branch; without one, the shop's first branch. */
async function issuePairingCode(
  db: MysqlDbClient,
  by: { businessId: string; user: { id: string; name: string }; deviceCode?: string },
  branchId: unknown,
  now: number,
  how = "Created a code",
): Promise<{ code: string; expiresAt: number }> {
  const branch = typeof branchId === "string" ? await findBranch(asCore(db), by.businessId, branchId, { open: true }) : null;
  const code = newPairingCode();
  const expiresAt = now + PAIRING_CODE_TTL_MS;
  await db.insert(pairingCodes).values({
    businessId: by.businessId,
    codeHash: hashToken(code),
    createdBy: by.user.id,
    createdAt: now,
    expiresAt,
    branchId: branch?.id ?? null,
  });
  await audit(db, {
    businessId: by.businessId,
    actor: { id: by.user.id, name: by.user.name },
    deviceCode: by.deviceCode,
    action: "device.pairingCode",
    summary: branch ? `${how} to add a till at ${branch.name}` : `${how} to add a till`,
  });
  return { code, expiresAt };
}

/**
 * "Connect to your shop" with the owner's login and password instead of a code (onboarding
 * note): first the shop's open branches if it has several, then, with the one chosen, a code the
 * new computer redeems at once (the usual pairing and download).
 */
export async function connectTill(
  db: MysqlDbClient,
  input: { login?: unknown; password?: unknown; branchId?: unknown },
  now = Date.now(),
): Promise<ConnectResponse> {
  const { record, owner } = await checkOwnerPassword(db, input, undefined, now);
  await assertOpen(db, record.businessId);
  const open = await db
    .select({ id: branches.id, name: branches.name })
    .from(branches)
    .where(and(eq(branches.businessId, record.businessId), isNull(branches.archivedAt)))
    .orderBy(asc(branches.createdAt), asc(branches.id));
  if (open.length > 1 && typeof input.branchId !== "string") return { branches: open };
  return issuePairingCode(db, { businessId: record.businessId, user: owner }, input.branchId, now, "Signed in on a new computer");
}

/**
 * "Put online again": a till that stopped being online (or was removed by the owner) signs in with
 * the owner's login and gets a new token for the same device, so its sync carries on where it
 * stopped. Any token it still had is ended first.
 */
export async function reconnectTill(
  db: MysqlDbClient,
  input: { login?: unknown; password?: unknown; deviceId?: unknown },
  now = Date.now(),
): Promise<{ deviceToken: string }> {
  const { record, owner } = await checkOwnerPassword(db, input, undefined, now);
  const [device] =
    typeof input.deviceId === "string"
      ? await db
          .select()
          .from(devices)
          .where(and(eq(devices.id, input.deviceId), eq(devices.businessId, record.businessId)))
          .limit(1)
      : [];
  if (!device) throw new AuthError("That login is for a different shop.", 400);
  const deviceToken = await withTransaction(asCore(db), async (coreTx) => {
    const tx = coreTx as unknown as MysqlDbClient;
    await endDevice(tx, device.id, now);
    return issueDeviceToken(tx, device as Device, "till");
  });
  await audit(db, {
    businessId: record.businessId,
    actor: { id: owner.id, name: owner.name },
    deviceCode: device.code,
    action: "device.reconnect",
    entityType: "device",
    entityId: device.id,
    summary: `${device.name} (${device.code}) is online again`,
  });
  return { deviceToken };
}

/** How long a QR code on a new computer can be approved, and then collected. */
export const LINK_TTL_MS = 10 * 60_000;
const LINK_INVALID = "That QR code isn't valid any more. Show a new one on the computer.";

/**
 * "Scan with your phone" (onboarding): a computer with no shop asks to join. It keeps the secret
 * and shows the link as a QR code; anyone can see the link, but only the secret collects the result.
 */
export async function startLink(db: MysqlDbClient, webUrl: string, now = Date.now()): Promise<LinkStart> {
  const id = crypto.randomUUID();
  const secret = newToken();
  const expiresAt = now + LINK_TTL_MS;
  await db.insert(linkRequests).values({ id, secretHash: hashToken(secret), createdAt: now, expiresAt });
  return { id, secret, url: `${webUrl.replace(/\/+$/, "")}/#/connect/${id}`, expiresAt };
}

/** The owner's phone, signed in to the shop, approves the computer for a branch with their PIN. */
export async function approveLink(
  db: MysqlDbClient,
  caller: Caller,
  input: { id?: unknown; branchId?: unknown; deviceName?: unknown; pin?: unknown },
  now = Date.now(),
): Promise<void> {
  await confirmManager(db, caller, input.pin, now);
  if (typeof input.branchId !== "string") throw new AuthError("Choose the branch.", 400);
  const branch = await findBranch(asCore(db), caller.businessId, input.branchId, { open: true });
  const approved = await withTransaction(asCore(db), async (coreTx) => {
    const tx = coreTx as unknown as MysqlDbClient;
    const [open] = await tx
      .select({ id: linkRequests.id })
      .from(linkRequests)
      .where(
        and(
          eq(linkRequests.id, String(input.id ?? "")),
          isNull(linkRequests.approvedAt),
          isNull(linkRequests.usedAt),
          gt(linkRequests.expiresAt, now),
        ),
      )
      .for("update")
      .limit(1);
    if (!open) return false;
    await tx
      .update(linkRequests)
      .set({
        businessId: caller.businessId,
        branchId: branch.id,
        deviceName: deviceName(input.deviceName, "Till"),
        approvedBy: caller.user!.id,
        approvedAt: now,
      })
      .where(eq(linkRequests.id, open.id));
    return true;
  });
  if (!approved) throw new AuthError(LINK_INVALID, 400);
}

/**
 * The computer asks every few seconds: still waiting, expired, or approved, in which case it gets a
 * one-time pairing code (minted now, never stored in plain text) and redeems it at once.
 */
export async function checkLink(
  db: MysqlDbClient,
  input: { id?: unknown; secret?: unknown },
  now = Date.now(),
): Promise<LinkCheck> {
  const result = await withTransaction(asCore(db), async (coreTx): Promise<LinkCheck | null> => {
    const tx = coreTx as unknown as MysqlDbClient;
    const [link] = await tx
      .select()
      .from(linkRequests)
      .where(and(eq(linkRequests.id, String(input.id ?? "")), eq(linkRequests.secretHash, hashToken(String(input.secret ?? "")))))
      .for("update")
      .limit(1);
    if (!link || link.usedAt) return null;
    if (!link.approvedAt || !link.businessId || !link.approvedBy)
      return link.expiresAt > now ? { waiting: true } : { expired: true };
    if (link.approvedAt + LINK_TTL_MS < now) return { expired: true };
    const [approver] = await tx
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(eq(users.id, link.approvedBy))
      .limit(1);
    await tx.update(linkRequests).set({ usedAt: now }).where(eq(linkRequests.id, link.id));
    const { code } = await issuePairingCode(
      tx,
      { businessId: link.businessId, user: approver! },
      link.branchId,
      now,
      "Approved a new computer from a phone",
    );
    return { code, deviceName: link.deviceName ?? "Till" };
  });
  if (!result) throw new AuthError(LINK_INVALID, 400);
  return result;
}

/** A new till redeems a pairing code and becomes a device of the business. Each code works once. */
export async function pairDevice(
  db: MysqlDbClient,
  input: { code?: unknown; deviceName?: unknown },
  now = Date.now(),
): Promise<Credentials> {
  const code = normalizePairingCode(input.code);
  const INVALID = "That code is wrong or has expired. Ask the owner for a new one.";
  if (!code) throw new AuthError(INVALID, 400);

  const paired = await withTransaction(asCore(db), async (coreTx) => {
    const tx = coreTx as unknown as MysqlDbClient;
    const [pairing] = await tx
      .select()
      .from(pairingCodes)
      .where(and(eq(pairingCodes.codeHash, hashToken(code)), isNull(pairingCodes.usedAt), gt(pairingCodes.expiresAt, now)))
      .for("update")
      .limit(1);
    if (!pairing) return null;
    await assertOpen(tx, pairing.businessId);
    const device = await createDevice(coreTx, {
      businessId: pairing.businessId,
      name: deviceName(input.deviceName, "Till"),
      branchId: pairing.branchId ?? undefined,
    });
    await tx.update(pairingCodes).set({ usedAt: now, deviceId: device.id }).where(eq(pairingCodes.id, pairing.id));
    return { device, deviceToken: await issueDeviceToken(tx, device, "till") };
  });
  if (!paired) throw new AuthError(INVALID, 400);

  await audit(db, {
    businessId: paired.device.businessId,
    actor: null,
    deviceCode: paired.device.code,
    action: "device.pair",
    summary: `Added ${paired.device.name} (${paired.device.code})`,
  });
  return {
    deviceToken: paired.deviceToken,
    device: deviceView(paired.device),
    context: await contextOf(db, paired.device.businessId, paired.device.id),
    user: null,
  };
}

/** Who a request is from: its device (required for everything but sign-up/in and pairing) and, with a live session, its user. */
export async function authenticate(
  db: MysqlDbClient,
  deviceToken: string | undefined,
  sessionToken: string | undefined,
  now = Date.now(),
  appVersion: string | null = null,
): Promise<Caller | null> {
  if (!deviceToken) return null;
  const [found] = await db
    .select({
      device: devices,
      revokedAt: deviceTokens.revokedAt,
      lastUsedAt: deviceTokens.lastUsedAt,
      browser: deviceTokens.browser,
      tokenHash: deviceTokens.tokenHash,
      appVersion: deviceTokens.appVersion,
    })
    .from(deviceTokens)
    .innerJoin(devices, eq(devices.id, deviceTokens.deviceId))
    .where(eq(deviceTokens.tokenHash, hashToken(deviceToken)))
    .limit(1);
  if (!found || found.revokedAt != null) return null;
  const updated = appVersion != null && appVersion !== found.appVersion;
  if (updated || found.lastUsedAt == null || now - found.lastUsedAt > TOUCH_EVERY_MS) {
    await db
      .update(deviceTokens)
      .set({ lastUsedAt: now, ...(updated && { appVersion }) })
      .where(eq(deviceTokens.tokenHash, found.tokenHash));
  }
  const caller: Caller = {
    device: { id: found.device.id, code: found.device.code, browser: found.browser },
    businessId: found.device.businessId,
    user: null,
    sessionHash: null,
  };
  if (!sessionToken) return caller;

  const sessionHash = hashToken(sessionToken);
  const [session] = await db
    .select({ session: authSessions, user: users })
    .from(authSessions)
    .innerJoin(users, eq(users.id, authSessions.userId))
    .where(
      and(eq(authSessions.tokenHash, sessionHash), eq(authSessions.deviceId, caller.device.id), isNull(authSessions.revokedAt)),
    )
    .limit(1);
  // An expired or foreign session is simply no session: the app shows its login screen.
  if (!session || session.session.expiresAt <= now || session.session.lastSeenAt + SESSION_IDLE_MS <= now) return caller;
  // Switched off since logging in: logged out everywhere.
  if (session.user.archivedAt != null) return caller;
  if (now - session.session.lastSeenAt > TOUCH_EVERY_MS) {
    await db.update(authSessions).set({ lastSeenAt: now }).where(eq(authSessions.tokenHash, sessionHash));
  }
  return { ...caller, user: toSafeUser(session.user), sessionHash };
}

/** After a successful PIN check on a device: a session for that user there. */
export async function startPinSession(db: MysqlDbClient, caller: Caller, user: SafeUser): Promise<string> {
  return startSession(db, { id: caller.device.id, businessId: caller.businessId }, user.id);
}

export async function endSession(db: MysqlDbClient, sessionHash: string, now = Date.now()): Promise<void> {
  await db
    .update(authSessions)
    .set({ revokedAt: now })
    .where(and(eq(authSessions.tokenHash, sessionHash), isNull(authSessions.revokedAt)));
}

export interface DeviceSummary {
  id: string;
  code: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
  revoked: boolean;
}

/** The business's devices, for the owner. */
export async function listDevices(db: MysqlDbClient, caller: Caller): Promise<DeviceSummary[]> {
  assertPermission(caller.user, "users.manage");
  const rows = await db
    .select({
      device: devices,
      lastUsedAt: sql<number | null>`MAX(${deviceTokens.lastUsedAt})`,
      active: sql<number>`SUM(${deviceTokens.revokedAt} IS NULL)`,
    })
    .from(devices)
    .leftJoin(deviceTokens, eq(deviceTokens.deviceId, devices.id))
    .where(eq(devices.businessId, caller.businessId))
    .groupBy(devices.id)
    .orderBy(asc(devices.createdAt), asc(devices.code));
  return rows.map((r) => ({
    ...deviceView(r.device),
    createdAt: r.device.createdAt,
    lastUsedAt: r.lastUsedAt,
    revoked: !Number(r.active),
  }));
}

/** Its token stops working and everyone signed in on it is signed out. */
export async function endDevice(db: MysqlDbClient, deviceId: string, now: number): Promise<void> {
  await withTransaction(asCore(db), async (coreTx) => {
    const tx = coreTx as unknown as MysqlDbClient;
    await tx
      .update(deviceTokens)
      .set({ revokedAt: now })
      .where(and(eq(deviceTokens.deviceId, deviceId), isNull(deviceTokens.revokedAt)));
    await tx
      .update(authSessions)
      .set({ revokedAt: now })
      .where(and(eq(authSessions.deviceId, deviceId), isNull(authSessions.revokedAt)));
  });
}

/** The owner removes another device of the shop. */
export async function revokeDevice(db: MysqlDbClient, caller: Caller, deviceId: string, now = Date.now()): Promise<void> {
  assertPermission(caller.user, "users.manage");
  if (deviceId === caller.device.id) throw new AuthError("You can't remove the device you're using.", 400);
  const [device] = await db
    .select()
    .from(devices)
    .where(and(eq(devices.id, deviceId), eq(devices.businessId, caller.businessId)))
    .limit(1);
  if (!device) throw new AuthError("No such device.", 400);
  await endDevice(db, deviceId, now);
  await audit(db, {
    businessId: caller.businessId,
    actor: { id: caller.user!.id, name: caller.user!.name },
    deviceCode: caller.device.code,
    action: "device.revoke",
    entityType: "device",
    entityId: deviceId,
    summary: `Removed ${device.name} (${device.code})`,
  });
}

/**
 * "Sign out of this browser": the device removes itself, so a copied token is useless afterwards.
 * Anyone at the device may do it (it only takes access away); signing in again makes a new device.
 */
export async function signOutDevice(db: MysqlDbClient, caller: Caller, now = Date.now()): Promise<void> {
  await endDevice(db, caller.device.id, now);
  await audit(db, {
    businessId: caller.businessId,
    actor: caller.user && { id: caller.user.id, name: caller.user.name },
    deviceCode: caller.device.code,
    action: "device.signOut",
    entityType: "device",
    entityId: caller.device.id,
    summary: `Signed out of device ${caller.device.code}`,
  });
}

function deviceName(input: unknown, fallback: string): string {
  const name = String(input ?? "")
    .trim()
    .slice(0, 60);
  return name || fallback;
}

/** A real hash of nothing, for constant-time misses (made once at start; no top-level await, see main.ts). */
const DUMMY_HASH = hashPassword(newToken());
