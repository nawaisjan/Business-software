// Makes the key pair behind "Forgot PIN" help (packages/core/src/users/pin-help.ts):
//   pnpm --filter @business-suite/server exec tsx scripts/pin-help-keys.ts <file for the private key>
// The private key goes only in that file (then on the server as SUPPORT_PIN_KEY, with a copy kept
// offline). The public key is printed: it goes in the app (PIN_HELP_PUBLIC_KEY). Run it again only
// to replace a leaked key: tills with the old public key can't be helped until they update.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { newPinHelpKeys } from "@business-suite/core";

const file = process.argv[2];
if (!file) {
  console.error("Say where to keep the private key, outside this project.");
  process.exit(1);
}
const { publicKey, privateKey } = newPinHelpKeys();
// "wx": never overwrites a key that is already in use.
writeFileSync(path.resolve(file), `${privateKey}\n`, { mode: 0o600, flag: "wx" });
console.log(`Public key, for the app: ${publicKey}`);
