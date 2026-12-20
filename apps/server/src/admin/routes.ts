import path from "node:path";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import fastifyStatic from "@fastify/static";
import { z } from "zod";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import { ADMIN_API_PREFIX, ADMIN_HEADER, ADMIN_SIGNED_OUT, type AdminCalls } from "@business-suite/api/admin";
import { AdminError, ADMIN_SESSION_MAX_MS, createAdminAuth, type AdminAuthOptions } from "./auth";
import { createPanelCalls, runPanelCall, type PanelCall, type PanelOptions } from "./calls";

/**
 * The Admin panel over HTTP: its page at /admin/ and its calls at /admin-api/<call>. The session is
 * an HttpOnly cookie the page's scripts can't read, sent only to these calls, and every call needs
 * a header another site can't add.
 */
export interface AdminPanelOptions extends AdminAuthOptions, PanelOptions {
  /** The built panel (apps/admin/dist). */
  webRoot?: string;
  /** ADMIN_HOST: the panel answers only at this host name, e.g. admin.example.com. */
  host?: string;
  signInRateLimit?: number;
}

const COOKIE = "bs_admin";
const PANEL_PATH = "/admin/";

const cookieOf = (request: FastifyRequest) =>
  request.headers.cookie
    ?.split(";")
    .map((pair) => pair.trim().split("="))
    .find(([name]) => name === COOKIE)?.[1];

function setCookie(reply: FastifyReply, request: FastifyRequest, token: string | null) {
  const parts = [
    `${COOKIE}=${token ?? ""}`,
    `Path=${ADMIN_API_PREFIX}`,
    `Max-Age=${token ? ADMIN_SESSION_MAX_MS / 1000 : 0}`,
    "HttpOnly",
    "SameSite=Strict",
    // Without it only when the panel is opened over plain http, on a developer's own computer.
    ...(request.protocol === "https" ? ["Secure"] : []),
  ];
  reply.header("set-cookie", parts.join("; "));
}

const signInSchema = z.object({ email: z.string().max(254), password: z.string().max(200), code: z.string().max(40) });
const proofSchema = z.union([z.object({ link: z.string().max(200) }), z.object({ setupCode: z.string().max(200) })]);
const enrolSchema = z
  .object({
    name: z.string().max(200),
    email: z.string().max(300),
    password: z.string().max(300),
    code: z.string().max(40),
    ticket: z.string().max(1000),
  })
  .and(proofSchema);

type Signed = { [C in "session" | "signIn" | "signOut" | "enrolStart" | "enrolFinish"]: AdminCalls[C]["output"] };

export async function addAdminPanel(app: FastifyInstance, db: MysqlDbClient, options: AdminPanelOptions): Promise<void> {
  const auth = createAdminAuth(db, options);
  const calls = createPanelCalls(db, options);

  const onlyHere = async (request: FastifyRequest, reply: FastifyReply) => {
    if (options.host && request.hostname !== options.host) return reply.callNotFound();
  };
  const onlyThePanel = async (request: FastifyRequest) => {
    if (request.headers[ADMIN_HEADER] !== "1") throw new AdminError("That request isn't valid.", 403);
  };
  // A list of its own for every route: the rate limiter adds itself to the list it is given.
  const api = () => ({ onRequest: [onlyHere, onlyThePanel] });

  if (options.webRoot)
    await app.register(async (panel) => {
      panel.addHook("onRequest", onlyHere);
      panel.addHook("onSend", async (_request, reply) => {
        reply.header("x-frame-options", "DENY").header("x-robots-tag", "noindex");
      });
      await panel.register(fastifyStatic, {
        root: options.webRoot!,
        prefix: PANEL_PATH,
        decorateReply: false,
        wildcard: false,
        redirect: true,
        setHeaders: (reply, filePath) =>
          reply.header(
            "cache-control",
            filePath.includes(`${path.sep}assets${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache",
          ),
      });
    });

  // Signing in and choosing a password: before anyone is signed in, so limited per address.
  const limited = () => ({ ...api(), config: { rateLimit: { max: options.signInRateLimit ?? 10, timeWindow: "1 minute" } } });
  const answer = <C extends keyof Signed>(_call: C, result: Signed[C]) => ({ result });

  app.post(`${ADMIN_API_PREFIX}session`, api(), async (request) => answer("session", await auth.session(cookieOf(request))));
  app.post(`${ADMIN_API_PREFIX}signIn`, limited(), async (request, reply) => {
    const { token, user } = await auth.signIn(signInSchema.parse(request.body));
    setCookie(reply, request, token);
    return answer("signIn", user);
  });
  app.post(`${ADMIN_API_PREFIX}signOut`, api(), async (request, reply) => {
    await auth.signOut(cookieOf(request));
    setCookie(reply, request, null);
    return answer("signOut", null);
  });
  app.post(`${ADMIN_API_PREFIX}enrolStart`, limited(), async (request) =>
    answer("enrolStart", await auth.enrolStart(proofSchema.parse(request.body))),
  );
  app.post(`${ADMIN_API_PREFIX}enrolFinish`, limited(), async (request, reply) => {
    const { token, ...done } = await auth.enrolFinish(enrolSchema.parse(request.body));
    setCookie(reply, request, token);
    return answer("enrolFinish", done);
  });

  app.post<{ Params: { call: string } }>(`${ADMIN_API_PREFIX}:call`, api(), async (request) => {
    const admin = await auth.find(cookieOf(request));
    if (!admin) throw new AdminError("Sign in first.", 401, ADMIN_SIGNED_OUT);
    const { call } = request.params;
    if (!Object.hasOwn(calls, call)) throw new AdminError("No such call.");
    return { result: await runPanelCall(calls, call as PanelCall, request.body, admin) };
  });
}
