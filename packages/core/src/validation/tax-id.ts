import { z } from "zod";

/**
 * A customer's or supplier's NTN (7 digits and a check digit) or CNIC (13 digits), as FBR's
 * sales tax annexes ask for the buyer and seller. Typed with or without dashes and spaces;
 * kept in FBR's written form (1234567-8, 12345-1234567-1). Blank = not given.
 */
export const taxIdSchema = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const digits = value.replace(/[\s-]/g, "");
    if (!digits) return "";
    if (/^\d{8}$/.test(digits)) return `${digits.slice(0, 7)}-${digits.slice(7)}`;
    if (/^\d{13}$/.test(digits)) return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Enter an NTN like 1234567-8 or a CNIC like 12345-1234567-1" });
    return z.NEVER;
  })
  .optional();

/** A sales tax registration number (STRN). Blank = not given. */
export const strnSchema = z
  .string()
  .trim()
  .max(20)
  .regex(/^[0-9A-Za-z-]*$/, "STRN can only contain letters, digits and dashes")
  .optional();
