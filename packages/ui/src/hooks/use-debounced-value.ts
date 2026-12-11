import * as React from "react";

/** `value`, updated only once it has stopped changing for `ms` (search-as-you-type: plan §5.3, 150 ms). */
export function useDebouncedValue<T>(value: T, ms = 150): T {
  const [debounced, setDebounced] = React.useState(value);
  React.useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}
