import * as React from "react";

/** Copies text; `copied` is true for a moment after. If the clipboard is refused, the text stays selectable on screen. */
export function useCopy(ms = 2000) {
  const [copied, setCopied] = React.useState(false);
  const copy = (text: string) =>
    void navigator.clipboard.writeText(text).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), ms);
      },
      () => {},
    );
  return { copied, copy };
}
