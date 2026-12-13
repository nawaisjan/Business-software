import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { fbrAttempts, fbrKeys } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import { FBR_ENVS, type FbrEnv } from "@business-suite/types";
import {
  FbrNoAnswer,
  sendPendingFbrBills,
  type Db,
  type FbrInvoice,
  type FbrKeyStore,
  type FbrSender,
  type FbrStep,
} from "@business-suite/core";

/**
 * FBR Digital Invoicing on the server (plans/research/fbr-integration.md, step 2). The rules
 * (what to send, when to retry, never twice) are in core (fbr/send.ts); this file holds what only
 * the server has: the encrypted PRAL keys, the calls to FBR from its fixed IP, the call log and
 * the background sender.
 */

/** PRAL's gateway; tests point it at a fake FBR. */
export const FBR_GATEWAY = "https://gw.fbr.gov.pk";
const PATHS: Record<FbrEnv, Record<FbrStep, string>> = {
  live: { validate: "/di_data/v1/di/validateinvoicedata", post: "/di_data/v1/di/postinvoicedata" },
  sandbox: { validate: "/di_data/v1/di/validateinvoicedata_sb", post: "/di_data/v1/di/postinvoicedata_sb" },
};
/** A reference list every valid key can read: used to check a key before saving it. */
const KEY_CHECK_PATH = "/pdi/v1/provinces";

export interface FbrServerOptions {
  /** FBR_SECRET_KEY: 32 bytes, as 64 hex characters or base64. Encrypts the keys at rest. */
  secret: string;
  /** FBR_SERVER_IP: the fixed address FBR must allow, shown to the owner. */
  serverAddress?: string | null;
  gateway?: string;
  /** How long to wait for FBR (default 30 s). */
  timeoutMs?: number;
}

/** Reads FBR_SECRET_KEY; anything but 32 bytes is refused at startup, never used weakly. */
export function parseFbrSecret(secret: string): Buffer {
  const value = secret.trim();
  const bytes = /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value, "hex") : Buffer.from(value, "base64");
  if (bytes.length !== 32) throw new Error("FBR_SECRET_KEY must be 32 bytes (64 hex characters, or base64).");
  return bytes;
}

/** AES-256-GCM; the business and environment are bound in, so a key copied to another row won't open. */
export function encryptFbrKey(secret: Buffer, businessId: string, env: FbrEnv, key: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret, iv);
  cipher.setAAD(Buffer.from(`${businessId}:${env}`));
  const data = Buffer.concat([cipher.update(key, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64")).join(".");
}

export function decryptFbrKey(secret: Buffer, businessId: string, env: FbrEnv, stored: string): string {
  const [iv, tag, data] = stored.split(".").map((part) => Buffer.from(part, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", secret, iv!);
  decipher.setAAD(Buffer.from(`${businessId}:${env}`));
  decipher.setAuthTag(tag!);
  return Buffer.concat([decipher.update(data!), decipher.final()]).toString("utf8");
}

/** Connection failures that mean nothing reached FBR (safe to send again). */
const NOT_SENT = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);

/** One HTTP call to FBR; no answer becomes FbrNoAnswer, saying whether the request may have arrived. */
async function callFbr(url: string, key: string, timeoutMs: number, body?: unknown): Promise<{ status: number; body: string }> {
  try {
    const response = await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { status: response.status, body: await response.text() };
  } catch (error) {
    const cause = (error as { cause?: { code?: string } }).cause;
    const code = cause?.code ?? (error as { code?: string }).code ?? "";
    const tlsProblem = /CERT|SSL|TLS/i.test(code);
    if (error instanceof Error && error.name === "TimeoutError") throw new FbrNoAnswer("FBR took too long to answer.", true);
    throw new FbrNoAnswer(code ? `no connection (${code})` : "no connection", !(NOT_SENT.has(code) || tlsProblem));
  }
}

export interface FbrServer {
  keys: FbrKeyStore;
  sender: FbrSender;
  /** Sends waiting bills every `intervalMs`; returns a stop function. */
  startWorker(options?: { intervalMs?: number; onError?: (error: unknown) => void }): () => void;
}

export function createFbrServer(db: MysqlDbClient, options: FbrServerOptions): FbrServer {
  const secret = parseFbrSecret(options.secret);
  const gateway = options.gateway ?? FBR_GATEWAY;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const row = (businessId: string, env: FbrEnv) => and(eq(fbrKeys.businessId, businessId), eq(fbrKeys.env, env));

  const keys: FbrKeyStore = {
    serverAddress: options.serverAddress?.trim() || null,
    async saved(businessId) {
      const rows = await db
        .select({ env: fbrKeys.env, last4: fbrKeys.last4 })
        .from(fbrKeys)
        .where(eq(fbrKeys.businessId, businessId));
      return Object.fromEntries(FBR_ENVS.map((env) => [env, rows.find((r) => r.env === env)?.last4 ?? null])) as Record<
        FbrEnv,
        string | null
      >;
    },
    async save(businessId, env, key, userId) {
      let answer: { status: number };
      try {
        answer = await callFbr(gateway + KEY_CHECK_PATH, key, timeoutMs);
      } catch {
        throw new Error("Couldn't reach FBR to check the key. Try again in a few minutes.");
      }
      if (answer.status === 401 || answer.status === 403)
        throw new Error(
          "FBR didn't accept this key. Check you copied the whole key, and that FBR has this shop's server address.",
        );
      if (answer.status !== 200) throw new Error("FBR couldn't check the key right now. Try again in a few minutes.");
      const last4 = key.slice(-4);
      const values = { secret: encryptFbrKey(secret, businessId, env, key), last4, createdAt: Date.now(), createdBy: userId };
      await db
        .insert(fbrKeys)
        .values({ businessId, env, ...values })
        .onDuplicateKeyUpdate({ set: values });
      return last4;
    },
    async remove(businessId, env) {
      await db.delete(fbrKeys).where(row(businessId, env));
    },
  };

  const sender: FbrSender = {
    async key(businessId, env) {
      const [saved] = await db.select({ secret: fbrKeys.secret }).from(fbrKeys).where(row(businessId, env));
      return saved ? decryptFbrKey(secret, businessId, env, saved.secret) : null;
    },
    call: (env, step, invoice: FbrInvoice, key) => callFbr(gateway + PATHS[env][step], key, timeoutMs, invoice),
    async log(entry) {
      await db.insert(fbrAttempts).values({ ...entry, request: JSON.stringify(entry.request) });
    },
  };

  /**
   * One round of sending. A database lock lets only one server process send at a time (two
   * processes overlap during a redeploy), so a bill is never posted twice; the lock goes with
   * its connection if the process dies.
   */
  async function sendRound() {
    const connection = await db.$client.getConnection();
    try {
      const [[lock]] = (await connection.query("SELECT GET_LOCK('bs_fbr_sender', 0) AS ok")) as unknown as [
        [{ ok: number | null }],
      ];
      if (lock?.ok !== 1) return;
      try {
        await sendPendingFbrBills(db as unknown as Db, sender);
      } finally {
        await connection.query("SELECT RELEASE_LOCK('bs_fbr_sender')");
      }
    } finally {
      connection.release();
    }
  }

  return {
    keys,
    sender,
    startWorker({ intervalMs = 60_000, onError = (error: unknown) => console.error("FBR sending failed:", error) } = {}) {
      let running = false;
      const tick = () => {
        if (running) return;
        running = true;
        sendRound()
          .catch(onError)
          .finally(() => (running = false));
      };
      const timer = setInterval(tick, intervalMs);
      timer.unref();
      tick();
      return () => clearInterval(timer);
    },
  };
}
