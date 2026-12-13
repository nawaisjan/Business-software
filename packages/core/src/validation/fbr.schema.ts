import { z } from "zod";
import { FBR_ENVS, FBR_MODES, type FbrEnv, type FbrMode } from "@business-suite/types";

/** A business's FBR setup as the owner sees it (never the keys themselves). */
export interface FbrSetup {
  mode: FbrMode;
  /** The last four characters of each saved key; null = none saved. */
  keys: Record<FbrEnv, string | null>;
  /** The address FBR must allow (the server's fixed IP), to give to FBR; null = not known on this server. */
  serverAddress: string | null;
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
