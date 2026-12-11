import { expect } from "vitest";
import type { FastifyInstance } from "fastify";
import { API_CHANNELS, type ChannelName } from "@business-suite/api";
import type { CompleteOnboardingInput } from "@business-suite/core";

/** Test helpers: calls to a server built per test (`app()` returns the current one). */

export const shop = (name: string): CompleteOnboardingInput => ({
  language: "en",
  businessName: name,
  businessType: "pharmacy",
  owner: { name: "Aslam", pin: "4321" },
});

export interface Creds {
  deviceToken?: string;
  sessionToken?: string;
  device: { id: string; code: string; name: string };
  context: { business: { id: string; name: string }; cashAccountId: string };
  user: { id: string; name: string; role: string } | null;
}

export type Tokens = { device?: string; session?: string };

export function testClient(app: () => FastifyInstance) {
  const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
    app().inject({ method: "POST", url, payload: body as object, headers });
  const auth = (c: Tokens) => ({
    ...(c.device && { authorization: `Bearer ${c.device}` }),
    ...(c.session && { "x-session-token": c.session }),
  });
  const api = (channel: ChannelName, args: unknown[], c: Tokens) => post(`/api/${API_CHANNELS[channel]}`, { args }, auth(c));
  const result = async (channel: ChannelName, args: unknown[], c: Tokens) => {
    const res = await api(channel, args, c);
    expect(res.statusCode, res.body).toBe(200);
    return res.json().result;
  };

  async function signUp(
    login = "0300-1234567",
    name = "Al-Karam Medical Store",
  ): Promise<Creds & { deviceToken: string; sessionToken: string }> {
    const res = await post("/auth/sign-up", { login, password: "secret-pass", onboarding: shop(name) });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  }

  /** Pairs a new till to the owner's shop (no one logged in on it yet). */
  async function pairTill(owner: Tokens, deviceName = "Counter 2"): Promise<Creds & { deviceToken: string }> {
    const { code } = (await post("/auth/pairing-codes", { pin: "4321" }, auth(owner))).json();
    const res = await post("/auth/pair", { code, deviceName });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  }

  return { post, auth, api, result, signUp, pairTill };
}
