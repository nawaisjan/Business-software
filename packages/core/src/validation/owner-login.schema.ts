import { z } from "zod";
import { toWhatsAppNumber } from "../lib/whatsapp-number";

/**
 * An owner signs in with a phone number or an email address (plans/research/server-auth.md).
 * Phones are stored as 923001234567 — so 0300…, +92 300… and 0092… are the same login — and
 * emails in lower case.
 */
export type Login = { email: string; phone?: undefined } | { phone: string; email?: undefined };

const EMAIL = z.string().email();

/** The login someone typed → its stored form, or null if it is neither a phone nor an email. */
export function parseLogin(input: unknown): Login | null {
  const text = String(input ?? "").trim();
  if (text.includes("@")) {
    const email = text.toLowerCase();
    return email.length <= 254 && EMAIL.safeParse(email).success ? { email } : null;
  }
  const phone = toWhatsAppNumber(text);
  return phone ? { phone } : null;
}

/** A stored login as its owner writes it: 0300 1234567 (other countries' numbers and emails stay as they are). */
export const formatLogin = (login: string) => login.replace(/^92(3\d{2})(\d{7})$/, "0$1 $2");

export const PASSWORD_MIN_LENGTH = 8;

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters for the password.`)
  .max(200, "That password is too long.");
