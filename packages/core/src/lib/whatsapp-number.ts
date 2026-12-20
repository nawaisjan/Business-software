/**
 * A phone number in the form WhatsApp links need (digits with country code, e.g.
 * 923001234567), or null if it can't be a WhatsApp number. Pakistani mobiles may be typed
 * as 0300…, 300…, +92 300…, 0092…; other countries need their + or 00 prefix.
 */
export function toWhatsAppNumber(phone: string | null | undefined): string | null {
  const raw = phone?.trim() ?? "";
  let digits = raw.replace(/\D/g, "");
  const international = raw.startsWith("+") || digits.startsWith("00");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (!international) {
    if (/^03\d{9}$/.test(digits)) digits = `92${digits.slice(1)}`;
    else if (/^3\d{9}$/.test(digits)) digits = `92${digits}`;
  }
  if (digits.startsWith("92")) return /^923\d{9}$/.test(digits) ? digits : null;
  return international && /^\d{8,15}$/.test(digits) ? digits : null;
}

/** The only outside links the app opens (WhatsApp shares); anything else from a screen is refused. */
export function isWhatsAppLink(url: string): boolean {
  return /^https:\/\/(wa\.me|api\.whatsapp\.com)\//.test(url);
}

/** wa.me link with the message ready; with a usable number it opens that chat directly. */
export function whatsAppUrl(text: string, phone?: string | null): string {
  return `https://wa.me/${toWhatsAppNumber(phone) ?? ""}?text=${encodeURIComponent(text)}`;
}
