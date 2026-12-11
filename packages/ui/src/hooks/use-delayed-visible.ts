import * as React from "react";

/**
 * True only once `active` has stayed true for `delayMs`. Loading indicators use this so a
 * fast response never flashes a skeleton (research: 200–400 ms, see plans/research/design-system.md).
 */
export function useDelayedVisible(active: boolean, delayMs = 200): boolean {
  const [visible, setVisible] = React.useState(false);
  React.useEffect(() => {
    if (!active) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [active, delayMs]);
  return visible;
}
