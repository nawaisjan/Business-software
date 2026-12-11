import * as React from "react";
import { createPortal } from "react-dom";
import { usePrint, type PrintKind } from "../lib/printing";

/**
 * Prints `children` once and closes, from any screen (Settings' test prints). The paper is
 * rendered off-screen in its own layer; the print stylesheet hides everything else.
 */
export function PrintOverlay({ kind, onDone, children }: { kind: PrintKind; onDone: () => void; children: React.ReactNode }) {
  const print = usePrint();
  const paperRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const id = setTimeout(() => void print(paperRef.current, kind, 1).finally(onDone), 200);
    return () => clearTimeout(id);
    // Prints once per overlay.
  }, []);
  return createPortal(
    <div className="print-overlay fixed -left-[10000px] top-0 bg-white" aria-hidden="true">
      <div ref={paperRef}>{children}</div>
    </div>,
    document.body,
  );
}
