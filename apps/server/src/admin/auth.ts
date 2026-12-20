import { and, count, eq, isNull } from "drizzle-orm";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { adminBackupCodes, admins, adminSessions, type Admin } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import { hashPassword, newCode, normalizeCode, verifyPassword, withTransaction, type Db } from "@business-suite/core";
import type { AdminSession, AdminUser, EnrolFinishInput, EnrolProof, EnrolStart } from "@business-suite/api/admin";
import { ADMIN_SIGNED_OUT } from "@business-suite/api/admin";
import { findLink, useUpLink } from "../one-time-links";
import { seal, unseal } from "../secrets";
import { hashToken, newToken } from "../tokens";
import { lockedUntilAfter, waitText } from "../lockout";
import { recordActivity } from "./activity";
import { authenticatorUrl, checkTotp, newTotpSecret } from "./totp";

/**
 * Our team's sign-in to the Admin panel: a password and a code from their phone. Nothing is shared
 * with the shops' logins. The first admin is made with the setup code from the server's settings,
 * and only while there is none; everyone after that gets a link from an admin.
 */

export const ADMIN_SESSION_IDLE_MS = 2 * 60 * 60_000;
export const ADMIN_SESSION_MAX_MS = 12 * 60 * 60_000;
const ENROL_MS = 30 * 60_000;
const TOUCH_EVERY_MS = 60_000;
const BACKUP_CODES = 8;
const BACKUP_CODE_LENGTH = 12;

/** A refusal to show as it is. */
export class AdminError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 403 | 409 | 423 = 400,
    readonly code?: typeof ADMIN_SIGNED_OUT,
  ) {
    super(message);
    this.name = "AdminError";
  }
}

export interface AdminAuthOptions {
  /** ADMIN_SECRET_KEY, 32 bytes: encrypts the phone apps' secrets. */
  secret: Buffer;
  /** ADMIN_SETUP_CODE: makes the first admin. Without it, none can be made from the panel. */
  setupCode?: string;
}

export const toAdminUser = (admin: Admin): AdminUser => ({
  id: admin.id,
  name: admin.name,
  email: admin.email,
  role: admin.role,
});

const WRONG = "That email, password or code is wrong.";
/** Same work for an unknown email, so timing doesn't tell which exist. */
const DUMMY_HASH = hashPassword(newToken());

export const adminPersonSchema = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(100, "That name is too long."),
  email: z.string().trim().toLowerCase().email("Enter an email address.").max(254, "That email is too long."),
});
/** Longer than a shop's: this login opens every shop's account. */
const PASSWORD_MIN_LENGTH = 12;
const enrolSchema = adminPersonSchema.extend({
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters for the password.`)
    .max(200, "That password is too long."),
});

export function createAdminAuth(db: MysqlDbClient, { secret, setupCode }: AdminAuthOptions) {
  const transaction = <T>(run: (tx: MysqlDbClient) => Promise<T>) =>
    withTransaction(db as unknown as Db, (tx) => run(tx as unknown as MysqlDbClient));

  /** Nobody can sign in yet. Counts everyone who ever enrolled, so removing people never opens setup again. */
  async function needsSetup(tx: MysqlDbClient = db): Promise<boolean> {
    const [row] = await tx.select({ n: count() }).from(admins);
    return row!.n === 0;
  }

  async function startSession(tx: MysqlDbClient, adminId: string, now: number): Promise<string> {
    const token = newToken();
    await tx.insert(adminSessions).values({ tokenHash: hashToken(token), adminId, createdAt: now, lastSeenAt: now });
    return token;
  }

  async function useBackupCode(adminId: string, typed: string, now: number): Promise<boolean> {
    const code = normalizeCode(typed, BACKUP_CODE_LENGTH);
    if (!code) return false;
    const [result] = await db
      .update(adminBackupCodes)
      .set({ usedAt: now })
      .where(
        and(
          eq(adminBackupCodes.adminId, adminId),
          eq(adminBackupCodes.codeHash, hashToken(code)),
          isNull(adminBackupCodes.usedAt),
        ),
      );
    return result.affectedRows === 1;
  }

  /** Who is choosing a password: the first admin (setup code), or the team member their link is for. */
  async function checkProof(tx: MysqlDbClient, proof: EnrolProof, now: number, lock = false) {
    if ("link" in proof) {
      const link = await findLink(tx, "teamInvite", proof.link, { now, lock });
      const [admin] = link ? await tx.select().from(admins).where(eq(admins.id, link.adminId!)).limit(1) : [];
      if (!link || !admin || admin.archivedAt != null)
        throw new AdminError("This link doesn't work any more. Ask an admin for a new one.");
      return { link, admin };
    }
    const given = Buffer.from(hashToken(String(proof.setupCode ?? "").trim()));
    if (!setupCode || !timingSafeEqual(given, Buffer.from(hashToken(setupCode))))
      throw new AdminError("That setup code is wrong.");
    if (!(await needsSetup(tx))) throw new AdminError("The panel is already set up. Sign in instead.", 409);
    return { link: null, admin: null };
  }

  return {
    needsSetup,

    /** The signed-in admin behind a cookie, or null. */
    async find(token: string | undefined, now = Date.now()): Promise<Admin | null> {
      if (!token) return null;
      const tokenHash = hashToken(token);
      const [found] = await db
        .select({ admin: admins, session: adminSessions })
        .from(adminSessions)
        .innerJoin(admins, eq(admins.id, adminSessions.adminId))
        .where(and(eq(adminSessions.tokenHash, tokenHash), isNull(adminSessions.revokedAt), isNull(admins.archivedAt)))
        .limit(1);
      if (!found) return null;
      const { createdAt, lastSeenAt } = found.session;
      if (now - createdAt >= ADMIN_SESSION_MAX_MS || now - lastSeenAt >= ADMIN_SESSION_IDLE_MS) return null;
      if (now - lastSeenAt > TOUCH_EVERY_MS)
        await db.update(adminSessions).set({ lastSeenAt: now }).where(eq(adminSessions.tokenHash, tokenHash));
      return found.admin;
    },

    async session(token: string | undefined): Promise<AdminSession> {
      const admin = await this.find(token);
      if (admin) return { state: "signedIn", user: toAdminUser(admin) };
      return { state: (await needsSetup()) ? "setup" : "signedOut" };
    },

    async signIn(
      input: { email: string; password: string; code: string },
      now = Date.now(),
    ): Promise<{ token: string; user: AdminUser }> {
      const email = input.email.trim().toLowerCase();
      const [admin] = await db
        .select()
        .from(admins)
        .where(and(eq(admins.email, email), isNull(admins.archivedAt)))
        .limit(1);
      if (admin?.lockedUntil != null && admin.lockedUntil > now)
        throw new AdminError(`Too many wrong tries. Try again in ${waitText(admin.lockedUntil - now)}.`, 423);

      const passwordOk = await verifyPassword(input.password, admin?.passwordHash ?? (await DUMMY_HASH));
      if (!admin?.passwordHash || !admin.totpSecret) throw new AdminError(WRONG, 401);
      const typed = input.code.replace(/\s/g, "");
      const step = passwordOk ? checkTotp(unseal(secret, admin.id, admin.totpSecret), typed, admin.totpLastStep, now) : null;
      if (!passwordOk || (step == null && !(await useBackupCode(admin.id, typed, now)))) {
        const failedAttempts = admin.failedAttempts + 1;
        const lockedUntil = lockedUntilAfter(failedAttempts, now);
        await db.update(admins).set({ failedAttempts, lockedUntil }).where(eq(admins.id, admin.id));
        if (lockedUntil != null) {
          await recordActivity(db, {
            admin,
            action: "auth.locked",
            summary: "Locked for a while: too many wrong tries to sign in",
          });
          throw new AdminError(`Too many wrong tries. Try again in ${waitText(lockedUntil - now)}.`, 423);
        }
        throw new AdminError(WRONG, 401);
      }

      const token = await transaction(async (tx) => {
        await tx
          .update(admins)
          .set({ failedAttempts: 0, lockedUntil: null, ...(step != null && { totpLastStep: step }) })
          .where(eq(admins.id, admin.id));
        return startSession(tx, admin.id, now);
      });
      const how = step == null ? "with a backup code" : "to the panel";
      await recordActivity(db, { admin, action: "auth.signIn", summary: `Signed in ${how}` });
      return { token, user: toAdminUser(admin) };
    },

    async signOut(token: string | undefined, now = Date.now()): Promise<void> {
      if (token)
        await db
          .update(adminSessions)
          .set({ revokedAt: now })
          .where(eq(adminSessions.tokenHash, hashToken(token)));
    },

    /** Step 1: a secret for their phone app. Nothing is saved until a code from it comes back. */
    async enrolStart(proof: EnrolProof, now = Date.now()): Promise<EnrolStart> {
      const { admin } = await checkProof(db, proof, now);
      const totpSecret = newTotpSecret();
      return {
        name: admin?.name ?? null,
        email: admin?.email ?? null,
        secret: totpSecret,
        authenticatorUrl: authenticatorUrl(totpSecret, admin?.email ?? "admin"),
        ticket: seal(secret, "enrol", JSON.stringify({ totpSecret, expiresAt: now + ENROL_MS })),
      };
    },

    /** Step 2: name, password and the first code. Earlier sessions and backup codes stop working. */
    async enrolFinish(
      input: EnrolFinishInput,
      now = Date.now(),
    ): Promise<{ token: string; user: AdminUser; backupCodes: string[] }> {
      const person = enrolSchema.parse(input);
      const totpSecret = readTicket(secret, input.ticket, now);
      const step = checkTotp(totpSecret, String(input.code).replace(/\s/g, ""), 0, now);
      if (step == null) throw new AdminError("That code is wrong. Type the 6 numbers your phone app shows now.");
      const passwordHash = await hashPassword(person.password);
      const backupCodes = Array.from({ length: BACKUP_CODES }, () => newCode(BACKUP_CODE_LENGTH));

      const done = await transaction(async (tx) => {
        const { link, admin } = await checkProof(tx, input, now, true);
        const id = admin?.id ?? crypto.randomUUID();
        const fields = {
          name: person.name,
          passwordHash,
          totpSecret: seal(secret, id, totpSecret),
          totpLastStep: step,
          failedAttempts: 0,
          lockedUntil: null,
        };
        if (link) {
          await useUpLink(tx, link.id, now);
          await tx.update(admins).set(fields).where(eq(admins.id, id));
          await tx
            .update(adminSessions)
            .set({ revokedAt: now })
            .where(and(eq(adminSessions.adminId, id), isNull(adminSessions.revokedAt)));
          await tx.delete(adminBackupCodes).where(eq(adminBackupCodes.adminId, id));
        } else {
          await tx.insert(admins).values({ id, email: person.email, role: "admin", createdAt: now, ...fields });
        }
        await tx.insert(adminBackupCodes).values(backupCodes.map((code) => ({ adminId: id, codeHash: hashToken(code) })));
        const [saved] = await tx.select().from(admins).where(eq(admins.id, id));
        await recordActivity(tx, {
          admin: saved!,
          action: "auth.enrol",
          summary: link ? "Set their password and phone app" : "Set up the panel",
        });
        return { token: await startSession(tx, id, now), user: toAdminUser(saved!) };
      });
      return { ...done, backupCodes };
    },
  };
}
export type AdminAuth = ReturnType<typeof createAdminAuth>;

function readTicket(secret: Buffer, ticket: unknown, now: number): string {
  try {
    const { totpSecret, expiresAt } = JSON.parse(unseal(secret, "enrol", String(ticket))) as {
      totpSecret: string;
      expiresAt: number;
    };
    if (expiresAt > now) return totpSecret;
  } catch {
    // Changed or not ours: the same answer as too late.
  }
  throw new AdminError("This took too long. Reload the page and start again.");
}
