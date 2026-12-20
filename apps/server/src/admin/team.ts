import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { admins, adminSessions, type Admin, type AdminRole } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import type { SendLink, TeamMember } from "@business-suite/api/admin";
import { createLink } from "../one-time-links";
import { recordActivity } from "./activity";
import { AdminError, toAdminUser } from "./auth";

/** Our own team: who may open the panel. Removing someone signs them out at once; their activity stays. */

export async function listTeam(db: MysqlDbClient, me: Admin): Promise<TeamMember[]> {
  const rows = await db
    .select({ admin: admins, lastSeenAt: sql<number | null>`MAX(${adminSessions.lastSeenAt})` })
    .from(admins)
    .leftJoin(adminSessions, eq(adminSessions.adminId, admins.id))
    .where(isNull(admins.archivedAt))
    .groupBy(admins.id)
    .orderBy(asc(admins.createdAt), asc(admins.id));
  return rows.map(({ admin, lastSeenAt }) => ({
    ...toAdminUser(admin),
    invited: admin.passwordHash == null,
    lastSeenAt,
    isYou: admin.id === me.id,
  }));
}

/** A team member other than the one asking, locked until the transaction ends. */
async function memberToChange(tx: MysqlDbClient, me: Admin, adminId: string): Promise<Admin> {
  if (adminId === me.id) throw new AdminError("You can't change this for yourself. Ask another admin.");
  const [member] = await tx
    .select()
    .from(admins)
    .where(and(eq(admins.id, adminId), isNull(admins.archivedAt)))
    .for("update")
    .limit(1);
  if (!member) throw new AdminError("This person isn't in the team any more.");
  return member;
}

async function teamLink(tx: MysqlDbClient, panelUrl: string, adminId: string): Promise<SendLink> {
  const { token, expiresAt } = await createLink(tx, "teamInvite", { adminId });
  return { url: `${panelUrl}/#/join/${token}`, phone: null, expiresAt };
}

export async function inviteMember(
  tx: MysqlDbClient,
  me: Admin,
  panelUrl: string,
  input: { name: string; email: string; role: AdminRole },
): Promise<SendLink> {
  const [known] = await tx.select().from(admins).where(eq(admins.email, input.email)).for("update").limit(1);
  if (known && known.archivedAt == null) throw new AdminError("Someone with this email is already in the team.", 409);
  const id = known?.id ?? crypto.randomUUID();
  // Coming back: they choose a new password and set up their phone app again.
  const fields = { name: input.name, role: input.role, archivedAt: null, passwordHash: null, totpSecret: null };
  if (known) await tx.update(admins).set(fields).where(eq(admins.id, id));
  else await tx.insert(admins).values({ id, email: input.email, ...fields });
  await recordActivity(tx, { admin: me, action: "team.invite", summary: `Invited ${input.name} to the team` });
  return teamLink(tx, panelUrl, id);
}

export async function newMemberLink(tx: MysqlDbClient, me: Admin, panelUrl: string, adminId: string): Promise<SendLink> {
  const member = await memberToChange(tx, me, adminId);
  await recordActivity(tx, { admin: me, action: "team.newLink", summary: `Made a new sign-in link for ${member.name}` });
  return teamLink(tx, panelUrl, adminId);
}

export async function setMemberRole(tx: MysqlDbClient, me: Admin, adminId: string, role: AdminRole): Promise<void> {
  const member = await memberToChange(tx, me, adminId);
  if (member.role === role) return;
  await tx.update(admins).set({ role }).where(eq(admins.id, adminId));
  await assertStillAdmin(tx, me);
  await recordActivity(tx, {
    admin: me,
    action: "team.role",
    summary: `Made ${member.name} ${role === "admin" ? "an admin" : "support"}`,
  });
}

export async function removeMember(tx: MysqlDbClient, me: Admin, adminId: string): Promise<void> {
  const now = Date.now();
  const member = await memberToChange(tx, me, adminId);
  await tx.update(admins).set({ archivedAt: now }).where(eq(admins.id, adminId));
  await assertStillAdmin(tx, me);
  await tx
    .update(adminSessions)
    .set({ revokedAt: now })
    .where(and(eq(adminSessions.adminId, adminId), isNull(adminSessions.revokedAt)));
  await recordActivity(tx, { admin: me, action: "team.remove", summary: `Removed ${member.name} from the team` });
}

/** The one asking must still be an admin when this saves: two admins removing each other can't both win. */
async function assertStillAdmin(tx: MysqlDbClient, me: Admin): Promise<void> {
  const [still] = await tx
    .select({ id: admins.id })
    .from(admins)
    .where(and(eq(admins.id, me.id), eq(admins.role, "admin"), isNull(admins.archivedAt)))
    .for("update");
  if (!still) throw new AdminError("You can't do this any more.", 403);
}
