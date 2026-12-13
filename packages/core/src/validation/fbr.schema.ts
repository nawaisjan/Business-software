import { z } from "zod";
import { HS_CODE_PATTERN } from "./item.schema";
import { FBR_ENVS, FBR_MODES, type FbrEnv, type FbrMode } from "@business-suite/types";

/** A business's FBR setup as the owner sees it (never the keys themselves). */
export interface FbrSetup {
  mode: FbrMode;
  /** The last four characters of each saved key; null = none saved. */
  keys: Record<FbrEnv, string | null>;
  /** The address FBR must allow (the server's fixed IP), to give to FBR; null = not known on this server. */
  serverAddress: string | null;
  /** The latest result of each sandbox test run. */
  tests: FbrTestResult[];
}

/** A PRAL key as pasted: spaces and line breaks around it are dropped (a common reason for FBR's "invalid key"). */
export const fbrSaveKeySchema = z.object({
  env: z.enum(FBR_ENVS),
  key: z
    .string()
    .transform((k) => k.replace(/\s+/g, ""))
    .pipe(z.string().min(20, "That doesn't look like an FBR key. Copy the whole key from FBR's email.").max(1000)),
});
export type FbrSaveKeyInput = z.input<typeof fbrSaveKeySchema>;

export const fbrSetModeSchema = z.object({ mode: z.enum(FBR_MODES) });
export type FbrSetModeInput = z.infer<typeof fbrSetModeSchema>;

/**
 * FBR's sandbox test cases our bills can make (PRAL's "DI Scenarios for Sandbox Testing"). FBR's
 * portal shows which ones a shop must pass; the rest (steel, telecom, petroleum…) aren't sold here.
 */
export const FBR_TEST_SCENARIOS = ["SN001", "SN002", "SN005", "SN006", "SN007", "SN008", "SN026", "SN027", "SN028"] as const;
export type FbrTestScenario = (typeof FBR_TEST_SCENARIOS)[number];

/** One sandbox test case's result, for the owner (FBR's message as given). */
export interface FbrTestResult {
  scenario: FbrTestScenario;
  outcome: "passed" | "failed" | "no-answer";
  message: string | null;
  invoiceNumber: string | null;
  /** When it ran (Unix ms). */
  at: number;
}

const fbrDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional();
const fbrId = z.coerce.number().int().positive();

/** Which of FBR's reference lists to read (its /pdi APIs); dates are yyyy-mm-dd, default today. */
export const fbrLookupSchema = z.discriminatedUnion("list", [
  z.object({ list: z.literal("provinces") }),
  z.object({ list: z.literal("hsCodes") }),
  z.object({ list: z.literal("units") }),
  z.object({ list: z.literal("saleTypes") }),
  z.object({ list: z.literal("docTypes") }),
  /** Rates for a sale type, from the seller's province (FBR's province code). */
  z.object({ list: z.literal("rates"), saleTypeId: fbrId, provinceCode: fbrId, date: fbrDay }),
  /** SRO schedules for a rate. */
  z.object({ list: z.literal("sroSchedules"), rateId: fbrId, provinceCode: fbrId, date: fbrDay }),
  /** Item serial numbers in an SRO schedule. */
  z.object({ list: z.literal("sroItems"), sroId: fbrId, date: fbrDay }),
  /** The units FBR allows for an HS code. */
  z.object({
    list: z.literal("hsUnits"),
    hsCode: z.string().regex(HS_CODE_PATTERN, "Enter the HS code like 3401.1100."),
    annexureId: fbrId.default(3),
  }),
]);
export type FbrLookupInput = z.input<typeof fbrLookupSchema>;

/** One entry of an FBR list: its id, its text, and a number when FBR gives one (a rate's percent). */
export interface FbrOption {
  id: string;
  label: string;
  value?: number;
}
