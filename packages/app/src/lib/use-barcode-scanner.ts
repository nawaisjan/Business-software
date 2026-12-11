import * as React from "react";
import { useDeviceSettings } from "./device-settings";
import { isTypingTarget } from "./use-hotkey";

/**
 * A USB/Bluetooth scanner types the code very fast and presses Enter. This catches that burst
 * when the focus isn't in a text box (a focused search box handles its own Enter), so a scan
 * always lands. A person typing is slower than the speed limit, so it never counts as a scan.
 */
export function useBarcodeScanner(onScan: (code: string) => void, enabled = true) {
  const { scannerMaxGapMs, scannerMinLength } = useDeviceSettings();
  const onScanRef = React.useRef(onScan);
  onScanRef.current = onScan;

  React.useEffect(() => {
    if (!enabled) return;
    let buffer = "";
    let last = 0;
    function onKeyDown(e: KeyboardEvent) {
      if (isTypingTarget(e.target)) return;
      const now = performance.now();
      if (e.key === "Enter") {
        if (buffer.length >= scannerMinLength && now - last <= scannerMaxGapMs) {
          e.preventDefault();
          onScanRef.current(buffer);
        }
        buffer = "";
        return;
      }
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) {
        buffer = "";
        return;
      }
      if (now - last > scannerMaxGapMs) buffer = "";
      buffer += e.key;
      last = now;
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [enabled, scannerMaxGapMs, scannerMinLength]);
}
