import { z } from "zod";

/** Trimmed, inner runs of spaces made one. */
const tidy = (s: string) => s.trim().replace(/\s+/g, " ");

/** A salt name compared ignoring case and spaces: "paracetamol" and " Paracetamol " are one salt. */
export const saltKey = (salt: string) => tidy(salt).toLocaleLowerCase();

/** A formula row as the form or Excel sends it, before it's tidied and checked. */
export const saltLineInputSchema = z.object({ salt: z.string(), strength: z.string().nullish() });
export type SaltLineInput = z.input<typeof saltLineInputSchema>;

/** One salt of a medicine's formula and its strength as printed ("500mg", "125mg/5ml"); null: none given. */
export const saltLineSchema = z.object({
  salt: z.string().transform(tidy).pipe(z.string().max(60, "Keep the salt name under 60 letters")),
  strength: z
    .string()
    .nullish()
    .transform((s) => (s ? tidy(s) : ""))
    .pipe(z.string().max(20, "Keep the strength under 20 letters"))
    .transform((s) => s || null),
});
export type SaltLine = z.output<typeof saltLineSchema>;

/**
 * A medicine's formula (plans/research/shop-types.md, 1b): up to 6 salts. Blank rows are dropped; a strength
 * without a salt and the same salt twice are refused. An empty list means no formula.
 */
export const compositionSchema = z
  .array(saltLineSchema)
  .transform((lines) => lines.filter((l) => l.salt || l.strength))
  .superRefine((lines, ctx) => {
    if (lines.some((l) => !l.salt)) ctx.addIssue({ code: "custom", message: "Enter the salt name for each strength." });
    if (lines.length > 6) ctx.addIssue({ code: "custom", message: "A formula can have up to 6 salts." });
    const seen = new Set<string>();
    for (const l of lines) {
      if (seen.has(saltKey(l.salt))) ctx.addIssue({ code: "custom", message: `${l.salt} is in the formula twice.` });
      seen.add(saltKey(l.salt));
    }
  });

/** Settings → Items → Formula list: a salt's new name, on every medicine that has it (a typo, or two spellings joined). */
export const renameSaltSchema = z.object({
  from: z.string().transform(tidy).pipe(z.string().min(1)),
  to: z.string().transform(tidy).pipe(z.string().min(1, "Enter the salt name").max(60, "Keep the salt name under 60 letters")),
});
export type RenameSaltInput = z.input<typeof renameSaltSchema>;
