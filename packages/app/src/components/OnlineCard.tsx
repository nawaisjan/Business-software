import * as React from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Cloud, RefreshCw } from "lucide-react";
import { Button, Card, CardHeader, CardTitle, ConfirmDialog, Input, ProgressBar, Skeleton, useToast } from "@business-suite/ui";
import { parseLogin, passwordSchema } from "@business-suite/core/client";
import type { SyncStatus } from "@business-suite/api";
import { ipcErrorMessage } from "../lib/errors";
import { useSessionStore } from "../lib/session-store";
import { formatTimeLabel } from "../lib/date-range";
import { useSyncStatus } from "./ConnectionStatus";

/**
 * Settings → Online (desktop; plans/research/sync-engine.md, B5). A shop that works on this computer
 * alone can be put online by its owner; once online, this shows how the sync is going.
 */
export function OnlineCard() {
  const { t } = useTranslation("settings");
  const { data: status, isLoading } = useSyncStatus();
  if (isLoading || !status) return <Skeleton className="h-48 w-full" />;
  return (
    <Card className="flex flex-col gap-4">
      <CardHeader>
        <CardTitle>{t("online.title")}</CardTitle>
      </CardHeader>
      {status.mode === "stopped" || status.state === "removed" ? (
        <GoOnline again={status.state === "removed" ? "removed" : "stopped"} />
      ) : status.mode === "online" ? (
        <OnlineStatus status={status} />
      ) : (
        <GoOnline />
      )}
    </Card>
  );
}

function OnlineStatus({ status }: { status: SyncStatus }) {
  const { t } = useTranslation(["settings", "common"]);
  const { refetch } = useSyncStatus();
  const deviceId = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() }).data?.deviceId;
  const branches = useQuery({ queryKey: ["branches"], queryFn: () => window.api.listBranches() }).data ?? [];
  const branch = branches.find((b) => b.tills.some((till) => till.id === deviceId));
  const till = branch?.tills.find((t) => t.id === deviceId);
  const syncNow = useMutation({ mutationFn: () => window.api.syncNow(), onSettled: () => refetch() });
  const isOwner = useSessionStore((s) => s.user?.role === "owner");
  const [stopping, setStopping] = React.useState(false);
  const stop = useMutation({
    mutationFn: () => window.api.stopOnline(),
    onSuccess: async () => {
      setStopping(false);
      await refetch();
    },
  });
  const rows: [string, React.ReactNode][] = [
    [t("settings:online.state"), t(`common:sync.state.${status.state}`)],
    [t("settings:online.lastSynced"), status.lastSyncedAt ? formatTimeLabel(status.lastSyncedAt) : t("common:sync.neverSynced")],
    [t("settings:online.waiting"), t("common:sync.waiting", { count: status.waiting })],
    [t("settings:online.thisTill"), till && branch ? `${till.name} (${till.code}) · ${branch.name}` : "—"],
    [t("settings:online.server"), status.server],
  ];
  return (
    <div className="flex flex-col gap-4">
      {status.upload && (
        <div className="flex flex-col gap-1.5" role="status">
          <p className="text-body font-medium text-neutral-900">
            {t("settings:online.uploading", { sent: status.upload.sent, total: status.upload.total })}
          </p>
          <ProgressBar value={status.upload.sent} max={status.upload.total} label={t("settings:online.title")} />
          <p className="text-caption text-neutral-500">{t("settings:online.uploadingHint")}</p>
        </div>
      )}
      {status.message && (
        <p role="alert" className="rounded-lg bg-danger-50 px-4 py-2.5 text-body text-danger-700">
          {status.message}
        </p>
      )}
      <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-body">
        {rows.map(([label, value]) => (
          <React.Fragment key={label}>
            <dt className="text-neutral-500">{label}</dt>
            <dd className="min-w-0 break-words text-neutral-900">{value}</dd>
          </React.Fragment>
        ))}
      </dl>
      <p className="text-caption text-neutral-500">{t("settings:online.addTillHint")}</p>
      <div>
        <Button
          variant="secondary"
          isLoading={syncNow.isPending}
          disabled={status.state === "removed"}
          onClick={() => syncNow.mutate()}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {t("common:sync.now")}
        </Button>
      </div>
      {isOwner && (
        <div className="flex flex-col gap-2 border-t border-neutral-100 pt-4">
          <p className="text-caption text-neutral-500">{t("settings:online.stop.hint")}</p>
          <div>
            <Button variant="ghost" onClick={() => setStopping(true)}>
              {t("settings:online.stop.button")}
            </Button>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={stopping}
        onOpenChange={(open) => !stop.isPending && setStopping(open)}
        title={t("settings:online.stop.title")}
        description={t("settings:online.stop.body", { count: status.waiting })}
        confirmLabel={t("settings:online.stop.button")}
        isLoading={stop.isPending}
        error={stop.error ? ipcErrorMessage(stop.error) : undefined}
        onConfirm={() => stop.mutate()}
      />
    </div>
  );
}

/**
 * The owner's online login (same rules as signing up on the web), a confirmation, then the upload.
 * `again`: this computer was online (stopped, or removed by the owner): the shop's login puts it
 * back, and it carries on where it stopped.
 */
function GoOnline({ again }: { again?: "stopped" | "removed" }) {
  const { t } = useTranslation(["settings", "auth"]);
  const toast = useToast();
  const isOwner = useSessionStore((s) => s.user?.role === "owner");
  const { refetch } = useSyncStatus();
  const [login, setLogin] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [showErrors, setShowErrors] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);
  const goOnline = useMutation({
    mutationFn: () => window.api.goOnline({ login: login.trim(), password }),
    onSuccess: async () => {
      setConfirming(false);
      toast.success(again ? t("settings:online.again.done") : t("settings:online.toast.started"));
      await refetch();
    },
  });

  const loginError = showErrors && !parseLogin(login) ? t("auth:account.loginInvalid") : undefined;
  // Going online creates the login (new-password rules); coming back only signs in with it.
  const passwordOk = again ? !!password : passwordSchema.safeParse(password).success;
  const passwordError = !showErrors
    ? undefined
    : !password
      ? t("auth:account.passwordRequired")
      : passwordOk
        ? undefined
        : t("auth:account.passwordTooShort");
  const confirmError = showErrors && !again && confirm !== password ? t("auth:account.passwordMismatch") : undefined;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setShowErrors(true);
    if (!parseLogin(login) || !passwordOk || (!again && confirm !== password)) return;
    if (again) goOnline.mutate();
    else setConfirming(true);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-3 rounded-lg bg-neutral-50 p-4">
        <Cloud className="mt-0.5 h-5 w-5 shrink-0 text-accent-600" aria-hidden="true" />
        <div className="flex flex-col gap-1 text-body text-neutral-700">
          <p className="font-medium text-neutral-900">
            {again ? t(`settings:online.again.${again}Title`) : t("settings:online.localTitle")}
          </p>
          <p>{again ? t("settings:online.again.body") : t("settings:online.localBody")}</p>
        </div>
      </div>
      {!isOwner ? (
        <p className="text-body text-neutral-500">{t("settings:online.ownerOnly")}</p>
      ) : (
        <form noValidate onSubmit={submit} className="flex max-w-md flex-col gap-4">
          <p className="text-body text-neutral-600">
            {again ? t("settings:online.again.formHint") : t("settings:online.formHint")}
          </p>
          <Input
            label={t("auth:account.login")}
            autoComplete="username"
            inputMode="email"
            value={login}
            onChange={(e) => setLogin(e.target.value)}
            placeholder={t("auth:account.loginPlaceholder")}
            error={loginError}
          />
          <Input
            label={t("auth:account.password")}
            type="password"
            autoComplete={again ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            hint={again ? undefined : t("auth:account.passwordHint")}
            error={passwordError}
          />
          {!again && (
            <Input
              label={t("auth:account.confirmPassword")}
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              error={confirmError}
            />
          )}
          {again && goOnline.error && (
            <p role="alert" className="rounded-lg bg-danger-50 px-4 py-2.5 text-body text-danger-700">
              {ipcErrorMessage(goOnline.error)}
            </p>
          )}
          <div>
            <Button type="submit" isLoading={again && goOnline.isPending}>
              {again ? t("settings:online.again.button") : t("settings:online.goOnline")}
            </Button>
          </div>
        </form>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => !goOnline.isPending && setConfirming(open)}
        title={t("settings:online.confirm.title")}
        description={t("settings:online.confirm.body", { login: login.trim() })}
        confirmLabel={t("settings:online.goOnline")}
        isLoading={goOnline.isPending}
        error={goOnline.error ? ipcErrorMessage(goOnline.error) : undefined}
        onConfirm={() => goOnline.mutate()}
      />
    </div>
  );
}
