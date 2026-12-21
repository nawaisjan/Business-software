import { count, eq } from "drizzle-orm";
import { z } from "zod";
import { businesses, devices } from "@business-suite/db/schema-mysql";
import { adminActivity, ownerLogins, shopAccounts, shopNotes, type Admin } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import {
  PIN_HELP_VALID_MS,
  readPinHelp,
  toWhatsAppNumber,
  withTransaction,
  type Db,
  type PinHelpDetails,
} from "@business-suite/core";
import { formatMoney, toPaisa, toRupees } from "@business-suite/types";
import { ADMIN_ONLY, PAYMENT_METHODS, SHOP_STATUSES, type AdminCall, type AdminCalls } from "@business-suite/api/admin";
import { audit, endDevice } from "../auth";
import { createPasswordLink, createShopInvite } from "../shops/owner-links";
import { readSettings, saveSettings } from "../shops/standing";
import { recordActivity } from "./activity";
import { AdminError, adminPersonSchema } from "./auth";
import { addPayment, cancelPayment, listDue, listPayments, paymentTotals, previewPayment } from "./payments";
import { getHome, getShop, giveDays, listActivity, listComputers, listShops, readOldHistory, startShop, stopShop } from "./shops";
import { lockAccount, pageOf, shopOrThrow } from "./shop-rows";
import { inviteMember, listTeam, newMemberLink, removeMember, setMemberRole } from "./team";

/** Every call of a signed-in admin: what it takes (checked), and what it does. Signing in is in routes.ts. */

type SignInCall = "session" | "signIn" | "signOut" | "enrolStart" | "enrolFinish";
export type PanelCall = Exclude<AdminCall, SignInCall>;

export interface PanelOptions {
  /** The shops' web app, for links sent to owners. */
  webUrl: string;
  /** Where the panel itself is, for links sent to our team. */
  panelUrl: string;
  /** SUPPORT_PIN_KEY: reads owners' "Forgot PIN" messages. Without it that page says so. */
  pinHelpKey?: string;
}

interface CallDefinition<C extends PanelCall> {
  input: z.ZodType<AdminCalls[C]["input"], z.ZodTypeDef, unknown>;
  run(input: AdminCalls[C]["input"], admin: Admin): Promise<AdminCalls[C]["output"] | void>;
}
type CallDefinitions = { [C in PanelCall]: CallDefinition<C> };

const id = z.string().uuid("This link isn't right. Open the page again.");
const none = z.object({}).strict();
const page = z.number().int().min(1).max(10_000);
const search = z.string().max(100).optional();
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable();
const words = (max: number, missing: string) => z.string().trim().min(1, missing).max(max, `Keep it under ${max} letters.`);
const rupees = z
  .number({ invalid_type_error: "Enter an amount." })
  .min(0, "The amount can't be below zero.")
  .max(10_000_000, "That amount is too big.");
const months = z.number().int().min(1, "At least 1 month.").max(36, "At most 36 months.");
const role = z.enum(["admin", "support"]);

const settingsSchema = z.object({
  trialDays: z.number().int().min(1, "At least 1 day.").max(90, "At most 90 days."),
  warningDays: z.number().int().min(0, "Enter 0 or more days.").max(60, "At most 60 days."),
  autoStop: z.boolean(),
  monthlyPrice: rupees,
  howToPay: z.string().trim().max(1000, "Keep it under 1000 letters."),
  whatsApp: z
    .string()
    .trim()
    .refine((phone) => !phone || toWhatsAppNumber(phone), "Enter a mobile number, like 0300 1234567.")
    .transform((phone) => toWhatsAppNumber(phone) ?? ""),
});

export function createPanelCalls(db: MysqlDbClient, options: PanelOptions): CallDefinitions {
  const change = <T>(run: (tx: MysqlDbClient) => Promise<T>) =>
    withTransaction(db as unknown as Db, (tx) => run(tx as unknown as MysqlDbClient));

  function readMessage(message: string): PinHelpDetails {
    if (!options.pinHelpKey) throw new AdminError("PIN help isn't set up on the server yet (SUPPORT_PIN_KEY).");
    return readPinHelp(options.pinHelpKey, message);
  }

  return {
    home: { input: none, run: () => getHome(db) },

    shopsList: {
      input: z.object({ status: z.enum(SHOP_STATUSES as [never]).optional(), search, page }),
      run: (input) => listShops(db, input),
    },
    shopGet: { input: z.object({ shopId: id }), run: ({ shopId }) => getShop(db, shopId) },
    shopStop: {
      input: z.object({ shopId: id, reason: words(200, "Say why.") }),
      run: ({ shopId, reason }, admin) => change((tx) => stopShop(tx, admin, shopId, reason)),
    },
    shopStart: { input: z.object({ shopId: id }), run: ({ shopId }, admin) => change((tx) => startShop(tx, admin, shopId)) },
    shopGiveDays: {
      input: z.object({
        shopId: id,
        seenLastDay: day,
        days: z.number().int().min(1, "At least 1 day.").max(365, "At most 365 days."),
      }),
      run: (input, admin) => change((tx) => giveDays(tx, admin, input)),
    },
    shopSetPrice: {
      input: z.object({ shopId: id, monthlyPrice: rupees.nullable() }),
      run: ({ shopId, monthlyPrice }, admin) =>
        change(async (tx) => {
          const { shop } = await lockAccount(tx, shopId);
          const price = monthlyPrice == null ? null : toPaisa(monthlyPrice);
          await tx.update(shopAccounts).set({ monthlyPrice: price }).where(eq(shopAccounts.businessId, shopId));
          const what = price == null ? "the usual price" : `${formatMoney(price)} a month`;
          await recordActivity(tx, { admin, action: "shop.price", businessId: shopId, summary: `Set ${shop.name} to ${what}` });
        }),
    },
    noteAdd: {
      input: z.object({ shopId: id, text: words(1000, "Write the note first.") }),
      run: async ({ shopId, text }, admin) => {
        await shopOrThrow(db, shopId);
        await db.insert(shopNotes).values({ businessId: shopId, text, adminName: admin.name });
      },
    },
    passwordLink: {
      input: z.object({ shopId: id }),
      run: ({ shopId }, admin) => change((tx) => createPasswordLink(tx, admin, options.webUrl, shopId)),
    },
    shopInvite: {
      input: z.object({
        shopName: words(100, "Enter the shop's name."),
        ownerName: words(100, "Enter the owner's name."),
        login: z.string().max(254),
      }),
      run: (input, admin) => change((tx) => createShopInvite(tx, admin, options.webUrl, input)),
    },

    paymentAdd: {
      input: z.object({
        id,
        shopId: id,
        seenLastDay: day,
        amount: rupees.refine((amount) => amount > 0, "Enter the amount they paid."),
        method: z.enum(PAYMENT_METHODS as [never]),
        months,
        note: z.string().trim().max(300, "Keep it under 300 letters.").optional(),
      }),
      run: (input, admin) => change((tx) => addPayment(tx, admin, input)),
    },
    paymentPreview: { input: z.object({ shopId: id, months }), run: (input) => previewPayment(db, input.shopId, input.months) },
    paymentCancel: {
      input: z.object({ paymentId: id }),
      run: ({ paymentId }, admin) => change((tx) => cancelPayment(tx, admin, paymentId)),
    },
    paymentsList: { input: z.object({ page }), run: (input) => listPayments(db, input.page) },
    paymentsDue: {
      input: z.object({ view: z.enum(["late", "soon"]), page }),
      run: (input) => listDue(db, input.view, input.page),
    },
    paymentsTotals: { input: none, run: () => paymentTotals(db) },

    computersList: {
      input: z.object({ search, oldOnly: z.boolean().optional(), page }),
      run: (input) => listComputers(db, input),
    },
    computerRemove: {
      input: z.object({ deviceId: id }),
      run: async ({ deviceId }, admin) => {
        const device = await change(async (tx) => {
          const [found] = await tx
            .select({ id: devices.id, name: devices.name, code: devices.code, shopId: businesses.id, shopName: businesses.name })
            .from(devices)
            .innerJoin(businesses, eq(businesses.id, devices.businessId))
            .where(eq(devices.id, deviceId))
            .limit(1);
          if (!found) throw new AdminError("This computer wasn't found.");
          await endDevice(tx, deviceId, Date.now());
          await recordActivity(tx, {
            admin,
            action: "computer.remove",
            businessId: found.shopId,
            summary: `Removed ${found.name} (${found.code}) from ${found.shopName}`,
          });
          return found;
        });
        // The owner sees it in their own activity log too.
        await audit(db, {
          businessId: device.shopId,
          actor: null,
          action: "device.revoke",
          entityType: "device",
          entityId: deviceId,
          summary: `Support removed ${device.name} (${device.code})`,
        });
      },
    },

    pinHelpRead: {
      input: z.object({ message: z.string().max(5000) }),
      run: async ({ message }) => {
        const asked = readMessage(message);
        // Only an online shop is known here: what an offline one calls itself can't be checked.
        const [shop] = await db
          .select({ id: businesses.id, name: businesses.name, phone: ownerLogins.phone, email: ownerLogins.email })
          .from(businesses)
          .leftJoin(ownerLogins, eq(ownerLogins.businessId, businesses.id))
          .where(eq(businesses.id, asked.businessId))
          .limit(1);
        return {
          shopName: shop?.name ?? asked.shopName,
          ownerName: asked.ownerName,
          till: asked.till,
          askedAt: asked.askedAt,
          expiresAt: asked.askedAt + PIN_HELP_VALID_MS,
          shop: shop ? { id: shop.id, login: shop.phone ?? shop.email } : null,
        };
      },
    },
    pinHelpCode: {
      input: z.object({ message: z.string().max(5000), checked: words(200, "Say how you checked it is the owner.") }),
      run: async ({ message, checked }, admin) => {
        const asked = readMessage(message);
        const [shop] = await db
          .select({ id: businesses.id })
          .from(businesses)
          .where(eq(businesses.id, asked.businessId))
          .limit(1);
        // Noted before the code is shown, so no code is ever given out without a trace.
        await recordActivity(db, {
          admin,
          action: "pinHelp.code",
          businessId: shop?.id,
          summary: `Gave a PIN code to ${asked.shopName} (${asked.ownerName}, ${asked.till}). Checked: ${checked}`,
        });
        return { code: asked.code };
      },
    },

    activityList: {
      input: z.object({ page }),
      run: async (input) => {
        const [rows, [found]] = await Promise.all([
          listActivity(db, pageOf(input.page)),
          db.select({ n: count() }).from(adminActivity),
        ]);
        return { rows, total: found!.n };
      },
    },

    teamList: { input: none, run: (_input, admin) => listTeam(db, admin) },
    teamInvite: {
      input: adminPersonSchema.extend({ role }),
      run: (input, admin) => change((tx) => inviteMember(tx, admin, options.panelUrl, input)),
    },
    teamNewLink: {
      input: z.object({ adminId: id }),
      run: (input, admin) => change((tx) => newMemberLink(tx, admin, options.panelUrl, input.adminId)),
    },
    teamSetRole: {
      input: z.object({ adminId: id, role }),
      run: (input, admin) => change((tx) => setMemberRole(tx, admin, input.adminId, input.role)),
    },
    teamRemove: {
      input: z.object({ adminId: id }),
      run: (input, admin) => change((tx) => removeMember(tx, admin, input.adminId)),
    },

    settingsGet: {
      input: none,
      run: async () => {
        const settings = await readSettings(db);
        return { ...settings, monthlyPrice: toRupees(settings.monthlyPrice) };
      },
    },
    settingsSave: {
      input: settingsSchema,
      run: (input, admin) =>
        change(async (tx) => {
          const before = await readSettings(tx);
          const after = { ...input, monthlyPrice: toPaisa(input.monthlyPrice) };
          await saveSettings(tx, after);
          const changed = (Object.keys(after) as (keyof typeof after)[]).filter((key) => before[key] !== after[key]);
          if (!changed.length) return;
          const told = changed.map((key) =>
            key === "howToPay" ? "how to pay" : `${key}: ${before[key] || "-"} → ${after[key] || "-"}`,
          );
          await recordActivity(tx, { admin, action: "settings.save", summary: `Changed settings (${told.join(", ")})` });
        }),
    },

    oldHistory: { input: none, run: () => readOldHistory(db) },
  };
}

/** Runs one call for a signed-in admin: their role first, then the input, then the work. */
export async function runPanelCall(calls: CallDefinitions, name: PanelCall, input: unknown, admin: Admin): Promise<unknown> {
  if (ADMIN_ONLY.has(name) && admin.role !== "admin") throw new AdminError("Only an admin can do this.", 403);
  const call = calls[name] as CallDefinition<PanelCall>;
  return (await call.run(call.input.parse(input ?? {}), admin)) ?? null;
}
