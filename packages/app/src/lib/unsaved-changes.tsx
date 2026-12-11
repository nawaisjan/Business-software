import * as React from "react";

type Report = (id: string, dirty: boolean) => void;
const UnsavedChangesContext = React.createContext<Report | null>(null);

/** Lets a page (Settings) ask "anything unsaved?" before it swaps what is on screen. */
export const UnsavedChangesProvider = UnsavedChangesContext.Provider;

/** A form tells the page around it whether it has unsaved changes. */
export function useReportUnsaved(dirty: boolean) {
  const report = React.useContext(UnsavedChangesContext);
  const id = React.useId();
  React.useEffect(() => {
    report?.(id, dirty);
    return () => report?.(id, false);
  }, [report, id, dirty]);
}

/** The page side: a stable `report` for the provider and `hasUnsaved()` to check before leaving. */
export function useUnsavedTracker() {
  const dirty = React.useRef(new Set<string>());
  const report = React.useCallback<Report>((id, isDirty) => {
    if (isDirty) dirty.current.add(id);
    else dirty.current.delete(id);
  }, []);
  const hasUnsaved = React.useCallback(() => dirty.current.size > 0, []);
  return { report, hasUnsaved };
}
