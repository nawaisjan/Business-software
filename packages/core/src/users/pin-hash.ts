import { scrypt, randomBytes, timingSafeEqual, type ScryptOptions } from "node:crypto";

/**
 * Salted scrypt (Node's built-in KDF, no native dependency), run asynchronously so hashing never
 * blocks other requests on the server. Stored as "salt:hash" for PINs (default cost) and
 * "scrypt:N:salt:hash" for passwords, which face the internet and get a higher cost.
 */
const KEY_LENGTH = 64;
const PASSWORD_COST = 2 ** 15;

function derive(secret: string, salt: string, options: ScryptOptions = {}): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(secret, salt, KEY_LENGTH, { ...options, maxmem: 256 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

async function verify(secret: string, salt: string, hash: string, options?: ScryptOptions): Promise<boolean> {
  const expected = Buffer.from(hash, "hex");
  if (expected.length !== KEY_LENGTH) return false;
  return timingSafeEqual(await derive(secret, salt, options), expected);
}

export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await derive(pin, salt)).toString("hex")}`;
}

export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  const [salt, hash, extra] = stored.split(":");
  return !!salt && !!hash && extra === undefined && verify(pin, salt, hash);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  return `scrypt:${PASSWORD_COST}:${salt}:${(await derive(password, salt, { N: PASSWORD_COST })).toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, cost, salt, hash] = stored.split(":");
  const N = Number(cost);
  return scheme === "scrypt" && Number.isInteger(N) && N > 1 && !!salt && !!hash && verify(password, salt, hash, { N });
}
