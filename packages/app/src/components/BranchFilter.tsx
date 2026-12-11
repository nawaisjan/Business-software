import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { create } from "zustand";
import { Store } from "lucide-react";
import { ChoiceFilter } from "./ListToolbar";
import { useBranchCount } from "../lib/use-branch-count";
import { useSessionStore } from "../lib/session-store";

const ALL = "";

/** The branch picked on Home, lists and reports (one choice for the whole session; "" = all). */
const useBranchViewStore = create<{ branchId: string; set: (branchId: string) => void }>((set) => ({
  branchId: ALL,
  set: (branchId) => set({ branchId }),
}));

/** Open branches (shared cache with Settings → Branches). */
function useOpenBranches() {
  const { data = [] } = useQuery({ queryKey: ["branches"], queryFn: () => window.api.listBranches() });
  return data.filter((b) => b.archivedAt == null);
}

/**
 * Which branch a view shows (plans/research/branches.md, B4): undefined = all. Staff tied to one
 * branch get theirs from the backend whatever is sent, so they never see the picker.
 */
export function useBranchView() {
  const multiBranch = useBranchCount() > 1;
  const ownBranch = useSessionStore((s) => s.user?.branchId ?? null);
  const picked = useBranchViewStore((s) => s.branchId);
  // A branch closed since it was picked shows everything again.
  const open = useOpenBranches().some((b) => b.id === picked);
  return {
    branchId: multiBranch && !ownBranch && open ? picked : undefined,
    /** Whether the picker shows: more than one branch, and the user works across them. */
    canPick: multiBranch && !ownBranch,
  };
}

/** "Lahore" for a branch id (lists show it in a column when all branches are shown). */
export function useBranchName() {
  const branches = useOpenBranches();
  return (id: string | null) => branches.find((b) => b.id === id)?.name ?? "";
}

/** The "Branch: All / Lahore / Karachi" chip; nothing when there's nothing to pick. */
export function BranchFilter() {
  const { t } = useTranslation("common");
  const { canPick } = useBranchView();
  const branches = useOpenBranches();
  const value = useBranchViewStore((s) => s.branchId);
  const set = useBranchViewStore((s) => s.set);
  if (!canPick) return null;
  return (
    <ChoiceFilter
      label={t("branchFilter.label")}
      icon={Store}
      active={!!value}
      value={value}
      onChange={set}
      options={[{ value: ALL, label: t("branchFilter.all") }, ...branches.map((b) => ({ value: b.id, label: b.name }))]}
    />
  );
}
