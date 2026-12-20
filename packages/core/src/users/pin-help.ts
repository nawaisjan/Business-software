import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  type KeyObject,
} from "node:crypto";
import { fromBase32, toBase32 } from "../lib/base32";
import { newCode, normalizeCode } from "../lib/codes";

/**
 * Help from us for an owner who lost both their PIN and their recovery code, on a till that may have
 * no internet (plans/Admin panel plan.md). The till makes a one-time code and locks it with our
 * public key; the owner sends that message to us on WhatsApp; our Admin panel, which has the
 * private key, reads the code back to them. There is no master key in the app to be copied: each
 * code opens one till, once, within a day.
 */
export const PIN_HELP_VALID_MS = 24 * 60 * 60_000;
const CODE_LENGTH = 8;
const PREFIX = "BSHELP1";
const KEY_ID_LENGTH = 8;
const KEY_BYTES = 32;
const TAG_BYTES = 16;

export interface PinHelpDetails {
  businessId: string;
  shopName: string;
  ownerName: string;
  till: string;
  askedAt: number;
  code: string;
}

// The fixed start of an X25519 key in DER; the 32 key bytes follow.
const PUBLIC_DER = Buffer.from("302a300506032b656e032100", "hex");
const PRIVATE_DER = Buffer.from("302e020100300506032b656e04220420", "hex");
const publicKeyOf = (raw: Buffer) => createPublicKey({ key: Buffer.concat([PUBLIC_DER, raw]), format: "der", type: "spki" });
const rawPublicKey = (key: KeyObject) => key.export({ format: "der", type: "spki" }).subarray(PUBLIC_DER.length);

/** Which key pair a message was made for, so the panel can say "made for an older key". */
const keyId = (publicKey: Buffer) => toBase32(createHash("sha256").update(publicKey).digest()).slice(0, KEY_ID_LENGTH);

/** The cipher's key and nonce: never used twice, since every message has a new key of its own. */
function cipherKey(shared: Buffer, messageKey: Buffer) {
  const bytes = Buffer.from(hkdfSync("sha256", shared, messageKey, "business-suite pin help", 44));
  return [bytes.subarray(0, 32), bytes.subarray(32)] as const;
}

/** On the till: the code to wait for, and the text only we can read. `publicKey`: 64 hex characters. */
export function askPinHelp(publicKey: string, details: Omit<PinHelpDetails, "code">): { code: string; message: string } {
  const ours = Buffer.from(publicKey, "hex");
  const code = newCode(CODE_LENGTH);
  const once = generateKeyPairSync("x25519");
  const messageKey = rawPublicKey(once.publicKey);
  const shared = diffieHellman({ privateKey: once.privateKey, publicKey: publicKeyOf(ours) });
  const cipher = createCipheriv("aes-256-gcm", ...cipherKey(shared, messageKey));
  const short = [
    details.businessId,
    details.shopName.slice(0, 60),
    details.ownerName.slice(0, 60),
    details.till.slice(0, 60),
    details.askedAt,
    code,
  ];
  const data = Buffer.concat([cipher.update(JSON.stringify(short), "utf8"), cipher.final()]);
  return { code, message: `${PREFIX}${keyId(ours)}${toBase32(Buffer.concat([messageKey, cipher.getAuthTag(), data]))}.` };
}

/** In the Admin panel: what a till asked, from the owner's whole WhatsApp message. `privateKey`: 64 hex characters. */
export function readPinHelp(privateKey: string, message: string): PinHelpDetails {
  const ours = createPrivateKey({
    key: Buffer.concat([PRIVATE_DER, Buffer.from(privateKey, "hex")]),
    format: "der",
    type: "pkcs8",
  });
  const [, found] = message.toUpperCase().match(new RegExp(`${PREFIX}([A-Z2-7\\s]+)\\.`)) ?? [];
  const text = found?.replace(/\s/g, "") ?? "";
  if (!text) throw new Error("This isn't a message from the app. Paste the whole message the owner sent.");
  if (!text.startsWith(keyId(rawPublicKey(createPublicKey(ours)))))
    throw new Error("This message was made for another key. Ask the owner to update the app and try again.");
  const bytes = fromBase32(text.slice(KEY_ID_LENGTH));
  try {
    const messageKey = bytes!.subarray(0, KEY_BYTES);
    const shared = diffieHellman({ privateKey: ours, publicKey: publicKeyOf(messageKey) });
    const decipher = createDecipheriv("aes-256-gcm", ...cipherKey(shared, messageKey), { authTagLength: TAG_BYTES });
    decipher.setAuthTag(bytes!.subarray(KEY_BYTES, KEY_BYTES + TAG_BYTES));
    const data = Buffer.concat([decipher.update(bytes!.subarray(KEY_BYTES + TAG_BYTES)), decipher.final()]).toString("utf8");
    const [businessId, shopName, ownerName, till, askedAt, code] = JSON.parse(data) as [
      string,
      string,
      string,
      string,
      number,
      string,
    ];
    return { businessId, shopName, ownerName, till, askedAt, code };
  } catch {
    throw new Error("Part of the message is missing or changed. Ask the owner to send it again.");
  }
}

/** The code as typed on the till, or null if it can't be one. */
export const normalizePinHelpCode = (input: unknown) => normalizeCode(input, CODE_LENGTH);

/** A new key pair: the public key goes in the app, the private key only on our server (SUPPORT_PIN_KEY). Hex. */
export function newPinHelpKeys(): { publicKey: string; privateKey: string } {
  const { publicKey, privateKey } = generateKeyPairSync("x25519");
  return {
    publicKey: rawPublicKey(publicKey).toString("hex"),
    privateKey: privateKey.export({ format: "der", type: "pkcs8" }).subarray(PRIVATE_DER.length).toString("hex"),
  };
}
