import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Save, DownloadCloud, UploadCloud, TriangleAlert } from "lucide-react";
import { Button, Input, Select, Card, CardHeader, CardTitle, Modal } from "@business-suite/ui";
import { updateBusinessProfileSchema, type UpdateBusinessProfileInput } from "@business-suite/core";
import { LANGUAGE_OPTIONS, PRINTER_OPTIONS } from "../lib/options";

export function SettingsScreen() {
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
      setBackupMessage("cancelled" in result ? null : `Backup saved to ${result.path}`);
    },
  });

  const [restoreConfirmOpen, setRestoreConfirmOpen] = React.useState(false);
  const restoreMutation = useMutation({
    mutationFn: () => window.api.restoreBackup(),
  });

  if (!business) return null;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-display text-neutral-900">Settings</h1>

      <Card className="flex flex-col gap-4">
        <CardHeader>
          <CardTitle>Business Profile</CardTitle>
        </CardHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={handleSubmit((values) => saveMutation.mutate(values))}
        >
          <Input label="Business Name" required {...register("name")} error={errors.name?.message} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Language"
              required
              value={watch("language")}
              onValueChange={(value) => setValue("language", value as UpdateBusinessProfileInput["language"], { shouldDirty: true })}
              options={LANGUAGE_OPTIONS}
            />
            <Input label="Currency" required {...register("currency")} error={errors.currency?.message} />
          </div>
          <Select
            label="Printer Default"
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
              Save Changes
            </Button>
          </div>
        </form>
      </Card>

      <Card className="flex flex-col gap-4">
        <CardHeader>
          <CardTitle>Backup & Restore</CardTitle>
        </CardHeader>
        <p className="text-body text-neutral-500">
          Back up your data to a file you keep somewhere safe (a USB drive works well). Restoring replaces
          everything currently in the app with what's in the backup file.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button variant="outline" onClick={() => backupMutation.mutate()} isLoading={backupMutation.isPending}>
            <DownloadCloud className="h-4 w-4" aria-hidden="true" />
            Backup Now
          </Button>
          <Button variant="outline" onClick={() => setRestoreConfirmOpen(true)}>
            <UploadCloud className="h-4 w-4" aria-hidden="true" />
            Restore from Backup
          </Button>
        </div>
        {backupMessage && <p className="text-caption text-success-600">{backupMessage}</p>}
      </Card>

      <Modal
        open={restoreConfirmOpen}
        onOpenChange={setRestoreConfirmOpen}
        title="Restore from backup?"
        footer={
          <>
            <Button variant="outline" onClick={() => setRestoreConfirmOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => restoreMutation.mutate()} isLoading={restoreMutation.isPending}>
              Restore & Restart
            </Button>
          </>
        }
      >
        <div className="flex gap-3">
          <TriangleAlert className="h-5 w-5 shrink-0 text-danger-500" aria-hidden="true" />
          <p className="text-body text-neutral-700">
            This replaces all current sales, parties, items, and stock with whatever is in the backup file
            you choose next. This can't be undone. The app will restart automatically once it's done.
          </p>
        </div>
      </Modal>
    </div>
  );
}
