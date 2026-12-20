import { useSearchParams } from "react-router-dom";
import type { DataTablePagination } from "@business-suite/ui";
import { ADMIN_PAGE_SIZE } from "@business-suite/api/admin";

/** A list's search, filter and page, kept in the address: Back returns to the same list. */
export function useListParams() {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "", 10) || 1);
  /** A new search or filter starts again at the first page. */
  const set = (changes: Record<string, string | undefined>) =>
    setParams(
      (now) => {
        const next = new URLSearchParams(now);
        if (!("page" in changes)) next.delete("page");
        for (const [key, value] of Object.entries(changes))
          if (value) next.set(key, value);
          else next.delete(key);
        return next;
      },
      { replace: true },
    );
  const pagination = (total: number): DataTablePagination => ({
    page,
    pageCount: Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE)),
    onPageChange: (next) => set({ page: String(next) }),
    summary:
      total === 0 ? undefined : `${(page - 1) * ADMIN_PAGE_SIZE + 1}–${Math.min(page * ADMIN_PAGE_SIZE, total)} of ${total}`,
    previousLabel: "Previous page",
    nextLabel: "Next page",
  });
  return { params, set, page, pagination };
}
