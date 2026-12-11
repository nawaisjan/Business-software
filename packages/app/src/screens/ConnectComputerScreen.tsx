import * as React from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { CircleCheck, ShieldAlert, Store } from "lucide-react";
import { Button, Card, Input } from "@business-suite/ui";
import { PageHeader } from "../components/PageHeader";
import { ipcErrorMessage } from "../lib/errors";
import { ChoiceCard } from "./onboarding/OnboardingSteps";

/**
 * Opened from the QR code a new computer shows ("Scan with your phone", onboarding): the owner, on
 * their phone in the web app, names the computer, chooses its branch and approves with their PIN.
 * The computer then joins by itself. Only someone who can manage staff gets here.
 */
export function ConnectComputerScreen() {
  const { t } = useTranslation("settings");
  const { linkId = "" } = useParams();
  const branches = (useQuery({ queryKey: ["branches"], queryFn: () => window.api.listBranches() }).data ?? []).filter(
    (b) => b.archivedAt == null,
  );
  const [deviceName, setDeviceName] = React.useState("");
  const [chosen, setChosen] = React.useState<string | null>(null);
  const [pin, setPin] = React.useState("");
  const [showErrors, setShowErrors] = React.useState(false);
  const branchId = chosen ?? (branches.length === 1 ? branches[0]!.id : null);
  const approve = useMutation({
    mutationFn: () => window.api.approveLink({ id: linkId, branchId: branchId!, deviceName: deviceName.trim(), pin }),
  });

  const errors = {
    name: !deviceName.trim() ? t("connectComputer.nameRequired") : undefined,
    branch: !branchId ? t("connectComputer.branchRequired") : undefined,
    pin: pin.length < 4 ? t("connectComputer.pinRequired") : undefined,
  };
  const shown = (error?: string) => (showErrors ? error : undefined);

  return (
    <div className="mx-auto flex max-w-xl flex-col">
      <PageHeader title={t("connectComputer.title")} />
      <Card className="flex flex-col gap-5 p-6">
        {approve.isSuccess ? (
          <div role="status" className="flex flex-col items-center gap-3 py-4 text-center">
            <CircleCheck className="size-10 text-success-600" aria-hidden />
            <p className="text-heading text-neutral-900">{t("connectComputer.done", { name: deviceName.trim() })}</p>
            <p className="text-body text-neutral-500">{t("connectComputer.doneHint")}</p>
          </div>
        ) : (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (Object.values(errors).some(Boolean)) setShowErrors(true);
              else approve.mutate();
            }}
            className="flex flex-col gap-5"
          >
            <p className="flex gap-2 rounded-lg bg-warning-50 px-4 py-3 text-body text-warning-800">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t("connectComputer.warning")}
            </p>
            <Input
              label={t("connectComputer.name")}
              hint={t("connectComputer.nameHint")}
              placeholder={t("connectComputer.namePlaceholder")}
              maxLength={60}
              autoFocus
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              error={shown(errors.name)}
              disabled={approve.isPending}
            />
            {branches.length > 1 && (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1.5 text-body font-medium text-neutral-800">{t("connectComputer.branch")}</legend>
                <div role="radiogroup" aria-label={t("connectComputer.branch")} className="grid grid-cols-2 gap-3">
                  {branches.map((b) => (
                    <ChoiceCard
                      key={b.id}
                      name="branch"
                      checked={branchId === b.id}
                      onSelect={() => setChosen(b.id)}
                      icon={Store}
                      label={b.name}
                    />
                  ))}
                </div>
                {shown(errors.branch) && (
                  <p role="alert" className="text-caption text-danger-600">
                    {errors.branch}
                  </p>
                )}
              </fieldset>
            )}
            <Input
              label={t("connectComputer.pin")}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              error={shown(errors.pin)}
              disabled={approve.isPending}
            />
            {approve.error && (
              <p role="alert" className="rounded-lg bg-danger-50 px-4 py-2.5 text-body text-danger-700">
                {ipcErrorMessage(approve.error)}
              </p>
            )}
            <Button type="submit" size="lg" isLoading={approve.isPending}>
              {t("connectComputer.submit")}
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
