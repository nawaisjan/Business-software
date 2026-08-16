import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import { Save, DownloadCloud, UploadCloud, TriangleAlert, UserPlus, UserRound, Warehouse as WarehouseIcon, Plus } from "lucide-react";
import { Button, Input, Select, Card, CardHeader, CardTitle, Modal, EmptyState } from "@business-suite/ui";
import {
  updateBusinessProfileSchema,
  createUserSchema,
  createWarehouseSchema,
  type UpdateBusinessProfileInput,
  type CreateUserInput,
  type CreateWarehouseInput,
} from "@business-suite/core/client";
import { LANGUAGE_OPTIONS, PRINTER_OPTIONS } from "../lib/options";

function AddStaffModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation(["settings", "common"]);
  const queryClient = useQueryClient();
  const [confirmPin, setConfirmPin] = React.useState("");
  const [confirmError, setConfirmError] = React.useState<string | null>(null);
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<CreateUserInput>({
    resolver: zodResolver(createUserSchema),
    defaultValues: { role: "cashier" },
  });

  const mutation = useMutation({
    mutationFn: (input: CreateUserInput) => window.api.createUser(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      reset({ role: "cashier" });
      setConfirmPin("");
      onClose();
    },
  });

  function submit(values: CreateUserInput) {
    if (values.pin !== confirmPin) {
      setConfirmError(t("settings:staff.pinMismatch"));
      return;
    }
    setConfirmError(null);
    mutation.mutate(values);
  }

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("settings:staff.addStaff")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button onClick={handleSubmit(submit)} isLoading={mutation.isPending}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={handleSubmit(submit)}>
        <Input label={t("common:name")} required {...register("name")} error={errors.name?.message} />
        <Input
          label={t("settings:staff.phoneNumber")}
          {...register("phone")}
          error={errors.phone?.message}
        />
        <Select
          label={t("settings:staff.role")}
          required
          value={watch("role")}
          onValueChange={(value) => setValue("role", value as CreateUserInput["role"])}
          options={[
            { value: "admin", label: t("settings:staff.roleAdmin") },
            { value: "cashier", label: t("settings:staff.roleCashier") },
          ]}
        />
        <Input
          label={t("settings:staff.pin")}
          type="password"
          inputMode="numeric"
          required
          {...register("pin")}
          error={errors.pin?.message}
          hint={t("settings:staff.pinHint")}
        />
        <Input
          label={t("settings:staff.confirmPin")}
          type="password"
          inputMode="numeric"
          required
          value={confirmPin}
          onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
          error={confirmError ?? undefined}
        />
      </form>
    </Modal>
  );
}

const STAFF_ROLE_LABEL_KEYS: Record<string, string> = {
  owner: "settings:staff.roleLabels.owner",
  admin: "settings:staff.roleLabels.admin",
  cashier: "settings:staff.roleLabels.cashier",
};

function AddWarehouseModal({
  open,
  branchId,
  onClose,
}: {
  open: boolean;
  branchId?: string;
  onClose: () => void;
}) {
  const { t } = useTranslation(["settings", "common"]);
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<CreateWarehouseInput>({ resolver: zodResolver(createWarehouseSchema) });

  const mutation = useMutation({
    mutationFn: (input: CreateWarehouseInput) => window.api.createWarehouse(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["warehouses"] });
      reset();
      onClose();
    },
  });

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("settings:warehouses.addWarehouse")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button onClick={handleSubmit((v) => mutation.mutate(v))} isLoading={mutation.isPending}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={handleSubmit((v) => mutation.mutate(v))}>
        <Input label={t("settings:warehouses.name")} required {...register("name")} error={errors.name?.message} />
        <Select
          label={t("settings:warehouses.branch")}
          value={watch("branchId") ?? ""}
          onValueChange={(value) => setValue("branchId", value || undefined)}
          options={[
            { value: "", label: t("settings:warehouses.standalone") },
            ...(branchId ? [{ value: branchId, label: t("settings:warehouses.mainBranch") }] : []),
          ]}
        />
        <Input label={t("settings:warehouses.address")} {...register("address")} error={errors.address?.message} />
      </form>
    </Modal>
  );
}

export function SettingsScreen() {
  const { t } = useTranslation(["settings", "common"]);
  const queryClient = useQueryClient();
  const { data: onboardingStatus } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
  });
  const business = onboardingStatus?.business;

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isDirty },
  } = useForm<UpdateBusinessProfileInput>({
    resolver: zodResolver(updateBusinessProfileSchema),
    values: business
      ? {
          name: business.name,
          language: business.language,
          currency: business.currency,
          printerPreference: business.printerPreference,
        }
      : undefined,
  });

  const saveMutation = useMutation({
    mutationFn: (input: UpdateBusinessProfileInput) => window.api.updateBusinessProfile(input),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["onboarding-status"] });
      reset({
        name: updated.name,
        language: updated.language,
        currency: updated.currency,
        printerPreference: updated.printerPreference,
      });
    },
  });

  const [backupMessage, setBackupMessage] = React.useState<string | null>(null);
  const backupMutation = useMutation({
    mutationFn: () => window.api.backupNow(),
    onSuccess: (result) => {
      setBackupMessage(
        "cancelled" in result ? null : t("settings:backup.savedTo", { path: result.path }),
      );
    },
  });

  const [restoreConfirmOpen, setRestoreConfirmOpen] = React.useState(false);
  const restoreMutation = useMutation({
    mutationFn: () => window.api.restoreBackup(),
  });

  const [addStaffOpen, setAddStaffOpen] = React.useState(false);
  const { data: staff = [] } = useQuery({
    queryKey: ["users"],
    queryFn: () => window.api.listUsers(),
  });

  const [addWarehouseOpen, setAddWarehouseOpen] = React.useState(false);
  const { data: warehouses = [] } = useQuery({
    queryKey: ["warehouses"],
    queryFn: () => window.api.listWarehouses(),
  });

  if (!business) return null;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-display text-neutral-900">{t("settings:title")}</h1>

      <Card className="flex flex-col gap-4">
        <CardHeader>
          <CardTitle>{t("settings:businessProfile.title")}</CardTitle>
        </CardHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={handleSubmit((values) => saveMutation.mutate(values))}
        >
          <Input
            label={t("settings:businessProfile.businessName")}
            required
            {...register("name")}
            error={errors.name?.message}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label={t("settings:businessProfile.language")}
              required
              value={watch("language")}
              onValueChange={(value) => setValue("language", value as UpdateBusinessProfileInput["language"], { shouldDirty: true })}
              options={LANGUAGE_OPTIONS}
            />
            <Input
              label={t("settings:businessProfile.currency")}
              required
              {...register("currency")}
              error={errors.currency?.message}
            />
          </div>
          <Select
            label={t("settings:businessProfile.printerDefault")}
            required
            value={watch("printerPreference")}
            onValueChange={(value) =>
              setValue("printerPreference", value as UpdateBusinessProfileInput["printerPreference"], {
                shouldDirty: true,
              })
            }
            options={PRINTER_OPTIONS}
          />
          <div className="flex justify-end">
            <Button type="submit" disabled={!isDirty} isLoading={saveMutation.isPending}>
              <Save className="h-4 w-4" aria-hidden="true" />
              {t("settings:businessProfile.saveChanges")}
            </Button>
          </div>
        </form>
      </Card>

      <Card className="flex flex-col gap-4">
        <CardHeader>
          <CardTitle>{t("settings:staff.title")}</CardTitle>
          <Button variant="outline" size="sm" onClick={() => setAddStaffOpen(true)}>
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            {t("settings:staff.addStaff")}
          </Button>
        </CardHeader>
        {staff.length === 0 ? (
          <EmptyState
            icon={UserRound}
            title={t("settings:staff.emptyTitle")}
            description={t("settings:staff.emptyDescription")}
          />
        ) : (
          <div className="flex flex-col divide-y divide-neutral-100">
            {staff.map((member) => (
              <div key={member.id} className="flex items-center justify-between py-3">
                <div>
                  <div className="text-body font-medium text-neutral-900">{member.name}</div>
                  <div className="text-caption text-neutral-500">
                    {member.phone ?? t("settings:staff.noPhone")}
                  </div>
                </div>
                <span className="rounded-full bg-neutral-100 px-3 py-1 text-caption capitalize text-neutral-700">
                  {STAFF_ROLE_LABEL_KEYS[member.role] ? t(STAFF_ROLE_LABEL_KEYS[member.role]!) : member.role}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="flex flex-col gap-4">
        <CardHeader>
          <CardTitle>{t("settings:warehouses.title")}</CardTitle>
          <Button variant="outline" size="sm" onClick={() => setAddWarehouseOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("settings:warehouses.addWarehouse")}
          </Button>
        </CardHeader>
        {warehouses.length === 0 ? (
          <EmptyState
            icon={WarehouseIcon}
            title={t("settings:warehouses.emptyTitle")}
            description={t("settings:warehouses.emptyDescription")}
          />
        ) : (
          <div className="flex flex-col divide-y divide-neutral-100">
            {warehouses.map((warehouse) => (
              <div key={warehouse.id} className="flex items-center justify-between py-3">
                <div>
                  <div className="text-body font-medium text-neutral-900">{warehouse.name}</div>
                  {warehouse.address && (
                    <div className="text-caption text-neutral-500">{warehouse.address}</div>
                  )}
                </div>
                {warehouse.branchId && (
                  <span className="rounded-full bg-neutral-100 px-3 py-1 text-caption text-neutral-700">
                    {t("settings:warehouses.mainBranch")}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="flex flex-col gap-4">
        <CardHeader>
          <CardTitle>{t("settings:backup.title")}</CardTitle>
        </CardHeader>
        <p className="text-body text-neutral-500">{t("settings:backup.description")}</p>
        <div className="flex flex-wrap gap-3">
          <Button variant="outline" onClick={() => backupMutation.mutate()} isLoading={backupMutation.isPending}>
            <DownloadCloud className="h-4 w-4" aria-hidden="true" />
            {t("settings:backup.backupNow")}
          </Button>
          <Button variant="outline" onClick={() => setRestoreConfirmOpen(true)}>
            <UploadCloud className="h-4 w-4" aria-hidden="true" />
            {t("settings:backup.restoreFromBackup")}
          </Button>
        </div>
        {backupMessage && <p className="text-caption text-success-600">{backupMessage}</p>}
      </Card>

      <Modal
        open={restoreConfirmOpen}
        onOpenChange={setRestoreConfirmOpen}
        title={t("settings:backup.restoreConfirmTitle")}
        footer={
          <>
            <Button variant="outline" onClick={() => setRestoreConfirmOpen(false)}>
              {t("common:cancel")}
            </Button>
            <Button variant="destructive" onClick={() => restoreMutation.mutate()} isLoading={restoreMutation.isPending}>
              {t("settings:backup.restoreAndRestart")}
            </Button>
          </>
        }
      >
        <div className="flex gap-3">
          <TriangleAlert className="h-5 w-5 shrink-0 text-danger-500" aria-hidden="true" />
          <p className="text-body text-neutral-700">{t("settings:backup.restoreWarning")}</p>
        </div>
      </Modal>

      <AddStaffModal open={addStaffOpen} onClose={() => setAddStaffOpen(false)} />
      <AddWarehouseModal
        open={addWarehouseOpen}
        branchId={onboardingStatus?.branchId}
        onClose={() => setAddWarehouseOpen(false)}
      />
    </div>
  );
}
