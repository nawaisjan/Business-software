import * as React from "react";

/**
 * Binds a single key (e.g. "F2", "F9", "Escape") to a handler for as long as the
 * calling screen is mounted. Ignores the key while it's typed into a text input
 * unless `allowInInputs` is set — F-keys are safe either way, but this stays
 * generic in case a future shortcut needs to fire only outside of typing.
 */
/** Whether a key press lands in something the person is typing into. */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
}

export function useHotkey(key: string, handler: () => void, options?: { enabled?: boolean; allowInInputs?: boolean }) {
  const handlerRef = React.useRef(handler);
  handlerRef.current = handler;

  React.useEffect(() => {
    if (options?.enabled === false) return;

    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== key) return;
      const isTyping = isTypingTarget(e.target);
      if (isTyping && !options?.allowInInputs && !key.startsWith("F")) return;
      e.preventDefault();
      handlerRef.current();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [key, options?.enabled, options?.allowInInputs]);
}
