import { useNavigate } from "react-router-dom";
import { onSheetEntry } from "@business-suite/ui";

/** Going to a page from an open sheet (the "+" list, search): takes the sheet's history step, so Back returns to the page under it. */
export function useSheetNavigate() {
  const navigate = useNavigate();
  return (to: string) => navigate(to, { replace: onSheetEntry() });
}
