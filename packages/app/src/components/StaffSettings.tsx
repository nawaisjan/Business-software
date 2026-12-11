import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { KeyRound, Pencil, UserPlus, UserRound } from "lucide-react";
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  Checkbox,
  EmptyState,
  Input,
  Modal,
  Select,
  SkeletonList,
  useToast,
} from "@business-suite/ui";
import { createUserSchema, updateUserSchema } from "@business-suite/core/client";
import type { UserRole } from "@business-suite/types";
import type { SafeUser } from "@business-suite/core";
import { QueryView } from "./QueryStates";
import { ResetPinModal } from "./PinDialogs";
import { NewRecoveryCodeDialog } from "./RecoveryCode";
import { useCan } from "../lib/use-can";
import { useSessionStore } from "../lib/session-store";
import { useErrorToast } from "../lib/use-error-toast";

/** Radix Select can't hold "": "All branches" uses this and maps to null. */
const ALL_BRANCHES = "__all__";
/** Roles that work at one branch once there are two (core BRANCH_ROLES). */
const ONE_BRANCH_ROLES: UserRole[] = ["cashier", "stock_keeper"];
const STAFF_ROLES: UserRole[] = ["admin", "cashier", "accountant", "stock_keeper"];

interface StaffForm {
  name: string;
  phone: string;
  role: UserRole;
  branchId: string | null;
  active: boolean;
  pin: string;
  confirmPin: string;
}

/**
 * Add a staff member, or edit one: name, phone, role, the branch they work at (only once there is
 * more than one branch) and whether they can still log in (someone who left is switched off).
 */
function StaffModal({ open, member, onClose }: { open: boolean; member: SafeUser | null; onClose: () => void }) {
  const { t } = useTranslation(["settings", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const me = useSessionStore((s) => s.user);
  const branchesQuery = useQuery({ queryKey: ["branches"], queryFn: () => window.api.listBranches() });
  const openBranches = (branchesQuery.data ?? []).filter((b) => b.archivedAt == null);
  const { data: status } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  /** New staff usually work where they're added: this till's branch. */
  const hereId =
    openBranches.length > 1 ? ((openBranches.find((b) => b.id === status?.branchId) ?? openBranches[0])?.id ?? null) : null;
  const blank: StaffForm = { name: "", phone: "", role: "cashier", branchId: null, active: true, pin: "", confirmPin: "" };
  const [form, setForm] = React.useState<StaffForm>(blank);
  const [errors, setErrors] = React.useState<Partial<Record<keyof StaffForm, string>>>({});
  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setForm(
      member
        ? {
            ...blank,
            name: member.name,
            phone: member.phone ?? "",
            role: member.role,
            branchId: member.branchId,
            active: member.archivedAt == null,
          }
        : { ...blank, branchId: hereId },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, member]);
  const set = <K extends keyof StaffForm>(key: K, value: StaffForm[K]) => setForm((f) => ({ ...f, [key]: value }));

  const isOwner = form.role === "owner";
  const isMe = member?.id === me?.id;
  const multiBranch = openBranches.length > 1;
  const showBranch = !isOwner && (multiBranch || form.branchId != null);
  const branchOptions = [
    ...(ONE_BRANCH_ROLES.includes(form.role) && multiBranch
      ? []
      : [{ value: ALL_BRANCHES, label: t("settings:staff.allBranches") }]),
    ...openBranches.map((b) => ({ value: b.id, label: b.name })),
  ];

  const mutation = useMutation({
    mutationFn: async () => {
      const common = {
        name: form.name,
        phone: form.phone || undefined,
        role: form.role,
        branchId: isOwner ? null : form.branchId,
      };
      if (member) return window.api.updateUser(updateUserSchema.parse({ ...common, id: member.id, active: form.active }));
      return window.api.createUser(createUserSchema.parse({ ...common, branchId: common.branchId ?? undefined, pin: form.pin }));
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ["users"] });
      void queryClient.invalidateQueries({ queryKey: ["branches"] });
      toast.success(t(member ? "settings:toast.staffSaved" : "settings:toast.staffAdded", { name: saved.name }));
      onClose();
    },
    onError: (e) => showError(e),
  });

  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    const next: typeof errors = {};
    if (!form.name.trim()) next.name = t("settings:staff.nameRequired");
    if (!member) {
      if (!/^\d{4,6}$/.test(form.pin)) next.pin = t("settings:staff.pinHint");
      else if (form.pin !== form.confirmPin) next.confirmPin = t("settings:staff.pinMismatch");
    }
    if (showBranch && multiBranch && ONE_BRANCH_ROLES.includes(form.role) && !form.branchId)
      next.branchId = t("settings:staff.branchRequired");
    setErrors(next);
    if (Object.keys(next).length === 0) mutation.mutate();
  }

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={member ? t("settings:staff.editTitle", { name: member.name }) : t("settings:staff.addStaff")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button onClick={() => submit()} isLoading={mutation.isPending}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <Input
          label={t("common:name")}
          required
          maxLength={60}
          value={form.name}
          onChange={(e) => set("name", e.target.value)}
          error={errors.name}
        />
        <Input
          label={t("settings:staff.phoneNumber")}
          maxLength={30}
          value={form.phone}
          onChange={(e) => set("phone", e.target.value)}
        />
        {!isOwner && (
          <Select
            label={t("settings:staff.role")}
            required
            disabled={isMe}
            value={form.role}
            onValueChange={(value) => {
              const role = value as UserRole;
              setForm((f) => ({
                ...f,
                role,
                branchId: f.branchId ?? (ONE_BRANCH_ROLES.includes(role) ? hereId : null),
              }));
            }}
            options={STAFF_ROLES.map((role) => ({ value: role, label: t(`settings:staff.roleOptions.${role}`) }))}
          />
        )}
        {showBranch && (
          <Select
            label={t("settings:staff.branch")}
            hint={t("settings:staff.branchHint")}
            required
            value={form.branchId ?? ALL_BRANCHES}
            onValueChange={(value) => set("branchId", value === ALL_BRANCHES ? null : value)}
            options={branchOptions}
            error={errors.branchId}
          />
        )}
        {member ? (
          !isMe &&
          !isOwner && (
            <Checkbox
              label={t("settings:staff.active")}
              hint={t("settings:staff.activeHint")}
              checked={form.active}
              onChange={(e) => set("active", e.target.checked)}
            />
          )
        ) : (
          <>
            <Input
              label={t("settings:staff.pin")}
              type="password"
              inputMode="numeric"
              required
              value={form.pin}
              onChange={(e) => set("pin", e.target.value.replace(/\D/g, "").slice(0, 6))}
              error={errors.pin}
              hint={t("settings:staff.pinHint")}
            />
            <Input
              label={t("settings:staff.confirmPin")}
              type="password"
              inputMode="numeric"
              required
              value={form.confirmPin}
              onChange={(e) => set("confirmPin", e.target.value.replace(/\D/g, "").slice(0, 6))}
              error={errors.confirmPin}
            />
          </>
        )}
      </form>
    </Modal>
  );
}

/** Settings → Staff: who can sign in, their roles, branches and PINs; the owner's recovery code. */
export function StaffSection() {
  const { t } = useTranslation(["settings", "auth"]);
  const canManageStaff = useCan("users.manage");
  const me = useSessionStore((s) => s.user);
  const [resetting, setResetting] = React.useState<SafeUser | null>(null);
  const [newCodeFor, setNewCodeFor] = React.useState<SafeUser | null>(null);
  const [editing, setEditing] = React.useState<SafeUser | "new" | null>(null);
  const staffQuery = useQuery({ queryKey: ["users"], queryFn: () => window.api.listUsers() });
  const branchesQuery = useQuery({ queryKey: ["branches"], queryFn: () => window.api.listBranches() });
  const branchName = new Map((branchesQuery.data ?? []).map((b) => [b.id, b.name]));
  const multiBranch = (branchesQuery.data ?? []).filter((b) => b.archivedAt == null).length > 1;

  return (
    <>
      <Card className="flex flex-col gap-4">
        <CardHeader>
          <CardTitle>{t("settings:staff.title")}</CardTitle>
          {canManageStaff && (
            <Button variant="outline" size="sm" onClick={() => setEditing("new")}>
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              {t("settings:staff.addStaff")}
            </Button>
          )}
        </CardHeader>
        <QueryView query={staffQuery} compact loading={<SkeletonList rows={3} />}>
          {(staff) =>
            staff.length === 0 ? (
              <EmptyState
                compact
                icon={UserRound}
                title={t("settings:staff.emptyTitle")}
                description={t("settings:staff.emptyDescription")}
                action={<Button onClick={() => setEditing("new")}>{t("settings:staff.addStaff")}</Button>}
              />
            ) : (
              <div className="flex flex-col divide-y divide-neutral-100">
                {[...staff]
                  .sort((a, b) => Number(a.archivedAt != null) - Number(b.archivedAt != null))
                  .map((member) => {
                    const off = member.archivedAt != null;
                    return (
                      <div
                        key={member.id}
                        className="flex items-center justify-between gap-3 py-3 max-md:flex-wrap max-md:gap-y-2"
                      >
                        <div className="min-w-0 max-md:flex-1">
                          <div
                            className={off ? "text-body font-medium text-neutral-500" : "text-body font-medium text-neutral-900"}
                          >
                            {member.name}
                          </div>
                          <div className="text-caption text-neutral-500">{member.phone ?? t("settings:staff.noPhone")}</div>
                        </div>
                        {/* Desktop: one row of actions then pills. Phones: pills beside the name, actions on a row below. */}
                        <div className="flex flex-wrap items-center justify-end gap-2 max-md:contents">
                          <div className="contents max-md:order-last max-md:-mx-2 max-md:flex max-md:w-full max-md:flex-wrap max-md:items-center max-md:gap-1">
                            {/* The owner's own row: their recovery code for a forgotten PIN. */}
                            {member.id === me?.id && member.role === "owner" && (
                              <>
                                {!member.hasRecoveryCode && (
                                  <span className="text-caption text-warning-700">{t("auth:recovery.missing")}</span>
                                )}
                                <Button variant="ghost" size="sm" onClick={() => setNewCodeFor(member)}>
                                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                                  {member.hasRecoveryCode ? t("auth:recovery.newAction") : t("auth:recovery.makeAction")}
                                </Button>
                              </>
                            )}
                            {canManageStaff && member.role !== "owner" && !off && (
                              <Button variant="ghost" size="sm" onClick={() => setResetting(member)}>
                                {t("auth:resetPin.action")}
                              </Button>
                            )}
                            {canManageStaff && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setEditing(member)}
                                aria-label={t("settings:staff.editTitle", { name: member.name })}
                              >
                                <Pencil className="h-4 w-4" aria-hidden="true" />
                                {t("settings:staff.edit")}
                              </Button>
                            )}
                          </div>
                          <div className="contents max-md:flex max-md:flex-wrap max-md:justify-end max-md:gap-1.5">
                            {off && (
                              <span className="rounded-full bg-neutral-100 px-3 py-1 text-caption text-neutral-500">
                                {t("settings:staff.switchedOff")}
                              </span>
                            )}
                            {multiBranch && member.role !== "owner" && (
                              <span className="rounded-full px-3 py-1 text-caption text-neutral-600 ring-1 ring-inset ring-neutral-200">
                                {member.branchId ? (branchName.get(member.branchId) ?? "") : t("settings:staff.allBranches")}
                              </span>
                            )}
                            <span className="rounded-full bg-neutral-100 px-3 py-1 text-caption text-neutral-700">
                              {member.role === "admin" && member.branchId
                                ? t("settings:staff.branchManager")
                                : t(`settings:staff.roleLabels.${member.role}`)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )
          }
        </QueryView>
      </Card>
      <StaffModal open={editing != null} member={editing === "new" ? null : editing} onClose={() => setEditing(null)} />
      <ResetPinModal user={resetting} onClose={() => setResetting(null)} />
      {newCodeFor && <NewRecoveryCodeDialog open owner={newCodeFor} onClose={() => setNewCodeFor(null)} />}
    </>
  );
}
