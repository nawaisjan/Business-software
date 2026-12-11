import * as React from "react";
import { useSearchParams } from "react-router-dom";

/**
 * Runs `handler(value)` once when the URL carries `?<name>=<value>` (e.g. the command
 * palette opening a party or invoice), then removes the parameter so refresh/back doesn't
 * repeat it. Works whether the screen was just opened or was already on screen.
 */
export function useSearchParamAction(name: string, handler: (value: string) => void) {
  const [params, setParams] = useSearchParams();
  const value = params.get(name);
  const handlerRef = React.useRef(handler);
  handlerRef.current = handler;

  React.useEffect(() => {
    if (value == null) return;
    handlerRef.current(value);
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete(name);
        return next;
      },
      { replace: true },
    );
  }, [name, value, setParams]);
}
