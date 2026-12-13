import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { fbrAttempts, fbrKeys } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import { FBR_ENVS, type FbrEnv } from "@business-suite/types";
import {
  FbrNoAnswer,
  FBR_TEST_SCENARIOS,
  fbrLookupPath,
  fbrTestResultOf,
  readFbrList,
  sendPendingFbrBills,
  type Db,
  type FbrInvoice,
  type FbrKeyStore,
  type FbrLookupInput,
  type FbrOption,
  type FbrServices,
  type FbrTestResult,
  type FbrTestScenario,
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
/** Lists asked per HS code or date add up: the oldest copies go first past this many. */
const MAX_LISTS = 500;

export interface FbrServerOptions {
  /** FBR_SECRET_KEY: 32 bytes, as 64 hex characters or base64. Encrypts the keys at rest. */
  secret: string;
  /** FBR_SERVER_IP: the fixed address FBR must allow, shown to the owner. */
  serverAddress?: string | null;
  gateway?: string;
  /** How long to wait for FBR (default 30 s). */
  timeoutMs?: number;
  /** How long a copy of an FBR list is used (default a day). */
  listTtlMs?: number;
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

export interface FbrServer extends FbrServices {
  /** Sends waiting bills every `intervalMs`; returns a stop function. */
  startWorker(options?: { intervalMs?: number; onError?: (error: unknown) => void }): () => void;
}

export function createFbrServer(db: MysqlDbClient, options: FbrServerOptions): FbrServer {
  const secret = parseFbrSecret(options.secret);
  const gateway = options.gateway ?? FBR_GATEWAY;
  const timeoutMs = options.timeoutMs ?? 30_000;
  // FBR's lists change rarely: one copy a day for every shop on this server.
  const listTtlMs = options.listTtlMs ?? 24 * 60 * 60_000;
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

  const lists = new Map<string, { at: number; options: FbrOption[] }>();
  const reading = new Map<string, Promise<FbrOption[]>>();

  /** Reads a list from FBR with the shop's key (production if saved, else sandbox). */
  async function readList(businessId: string, input: FbrLookupInput, path: string): Promise<FbrOption[]> {
    const key = (await sender.key(businessId, "live")) ?? (await sender.key(businessId, "sandbox"));
    if (!key) throw new Error("Save your FBR key first.");
    const answer = await callFbr(gateway + path, key, timeoutMs).catch(() => null);
    if (answer?.status === 401 || answer?.status === 403)
      throw new Error("FBR did not accept the key. Check the key and that this server's address is allowed.");
    if (answer?.status !== 200) throw new Error("Couldn't get FBR's list. Try again in a few minutes.");
    let body: unknown;
    try {
      body = JSON.parse(answer.body);
    } catch {
      throw new Error("FBR sent a list we couldn't read.");
    }
    const options = readFbrList(input.list, body);
    lists.delete(path);
    lists.set(path, { at: Date.now(), options });
    if (lists.size > MAX_LISTS) lists.delete(lists.keys().next().value!);
    return options;
  }

  /** The day's copy, else FBR's list now; if FBR can't answer, yesterday's copy beats nothing. */
  async function lookup(businessId: string, input: FbrLookupInput): Promise<FbrOption[]> {
    const path = fbrLookupPath(input);
    const saved = lists.get(path);
    if (saved && Date.now() - saved.at < listTtlMs) return saved.options;
    // Shops asking at once share one call to FBR; if another shop's call fails (its key), this shop tries with its own.
    const shared = reading.get(path);
    const own = () => {
      const pending: Promise<FbrOption[]> = readList(businessId, input, path).finally(() => {
        if (reading.get(path) === pending) reading.delete(path);
      });
      reading.set(path, pending);
      return pending;
    };
    return (shared ? shared.catch(own) : own()).catch((error: unknown) => {
      if (saved) return saved.options;
      throw error;
    });
  }

  /** Each test's latest run, read back from the call log (newest first; the request names the test). */
  async function lastTests(businessId: string): Promise<FbrTestResult[]> {
    const runs = await db
      .select()
      .from(fbrAttempts)
      .where(and(eq(fbrAttempts.businessId, businessId), eq(fbrAttempts.env, "sandbox"), isNull(fbrAttempts.saleId)))
      .orderBy(desc(fbrAttempts.createdAt))
      .limit(200);
    const latest = new Map<FbrTestScenario, FbrTestResult>();
    for (const run of runs) {
      const scenario = (JSON.parse(run.request) as { scenarioId?: string }).scenarioId as FbrTestScenario;
      if (!FBR_TEST_SCENARIOS.includes(scenario) || latest.has(scenario)) continue;
      latest.set(scenario, fbrTestResultOf(scenario, run.httpStatus, run.response ?? "", run.createdAt));
    }
    return [...latest.values()];
  }

  return {
    keys,
    sender,
    lookup,
    lastTests,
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
