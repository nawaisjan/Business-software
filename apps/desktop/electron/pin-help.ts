import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import type { AskedPinHelp, PinHelpDesk } from "@business-suite/api/service";

const require = createRequire(import.meta.url);
const { app } = require("electron") as typeof import("electron");

/**
 * "Forgot PIN" with our help (core users/pin-help.ts): what this computer remembers between asking
 * us and typing our code. A file of this computer, never the (synced) shop database; it holds only
 * the code's hash and a message nobody but us can read.
 */
const askedPath = () => path.join(app.getPath("userData"), "pin-help.json");

export const pinHelp: PinHelpDesk = {
  // Its private key is only on our server (SUPPORT_PIN_KEY); apps/server/scripts/pin-help-keys.ts makes a pair.
  publicKey: "96c3171ac3e197ba8ba1284f807968c170d76bb17ea4829cb8dab21fcbb70c43",
  // Our WhatsApp number (923001234567) once there is one; until then the owner picks the chat.
  whatsApp: "",
  read() {
    try {
      return JSON.parse(fs.readFileSync(askedPath(), "utf8")) as AskedPinHelp;
    } catch {
      return null; // nothing asked, or unreadable: they ask again
    }
  },
  write(asked) {
    if (asked) fs.writeFileSync(askedPath(), JSON.stringify(asked), { mode: 0o600 });
    else fs.rmSync(askedPath(), { force: true });
  },
};
