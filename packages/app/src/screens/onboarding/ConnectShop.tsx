import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { KeyRound, Loader2, LogIn, QrCode as QrIcon, Store } from "lucide-react";
import { Button, Input, ProgressBar, Skeleton } from "@business-suite/ui";
import { parseLogin } from "@business-suite/core/client";
import { ipcErrorMessage } from "../../lib/errors";
import { useSyncStatus } from "../../components/ConnectionStatus";
import { QrCode } from "../../components/QrCode";
import { ChoiceCard, StepFrame } from "./OnboardingSteps";

type Way = "scan" | "signIn" | "code";
const codeLength = (code: string) => code.replace(/[^A-Z0-9]/gi, "").length;

/**
 * "Connect to your shop" (desktop first run; plans/research/sync-engine.md, onboarding): a new
 * computer joins a shop that is already online. Easiest first: a QR code the owner's phone
 * approves; or the owner's login (then the branch it's at, if there are several); or a code from
 * Settings → Branches → Add a till. The shop then downloads with progress and staff log in with
 * their PIN as usual.
 */
export function ConnectShop({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation(["onboarding", "auth"]);
  const queryClient = useQueryClient();
  const [way, setWay] = React.useState<Way>("scan");
  const [login, setLogin] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [code, setCode] = React.useState("");
  const [deviceName, setDeviceName] = React.useState("");
  const [branches, setBranches] = React.useState<{ id: string; name: string }[] | null>(null);
  const [branchId, setBranchId] = React.useState<string | null>(null);
  const [showErrors, setShowErrors] = React.useState(false);

  const connect = useMutation({
    mutationFn: () =>
      window.api.joinShop(
        way === "code"
          ? { code, deviceName: deviceName.trim() }
          : { login: login.trim(), password, branchId: branchId ?? undefined, deviceName: deviceName.trim() },
      ),
    onSuccess: (result) => {
      // Several branches: which one is this computer at? Then the same button connects.
      if ("branches" in result) {
        setShowErrors(false);
        return setBranches(result.branches);
      }
      // The shop is on this computer now: the app moves on to the login screen.
      void queryClient.invalidateQueries({ queryKey: ["onboarding-status"] });
    },
  });
  const download = useSyncStatus().data?.download;

  const errors = {
    login: way === "signIn" && !parseLogin(login) ? t("auth:account.loginInvalid") : undefined,
    password: way === "signIn" && !password ? t("auth:account.passwordRequired") : undefined,
    code: way === "code" && codeLength(code) !== 8 ? t("join.codeInvalid") : undefined,
    name: way !== "scan" && !deviceName.trim() ? t("join.nameRequired") : undefined,
    branch: branches && !branchId ? t("join.branchRequired") : undefined,
  };
  const shown = (error?: string) => (showErrors ? error : undefined);

  function chooseWay(next: Way) {
    setWay(next);
    setBranches(null);
    setBranchId(null);
    setShowErrors(false);
    connect.reset();
  }

  return (
    <StepFrame
      title={t("join.title")}
      hint={t("join.hint")}
      onBack={onBack}
      submitLabel={t("join.submit")}
      isSubmitting={connect.isPending}
      onSubmit={way === "scan" ? undefined : () => (Object.values(errors).some(Boolean) ? setShowErrors(true) : connect.mutate())}
    >
      <div className="flex flex-col gap-4">
        <div role="radiogroup" aria-label={t("join.how")} className="grid grid-cols-3 gap-3">
          <ChoiceCard
            name="way"
            checked={way === "scan"}
            onSelect={() => chooseWay("scan")}
            icon={QrIcon}
            label={t("join.scan")}
            hint={t("join.scanHint")}
          />
          <ChoiceCard
            name="way"
            checked={way === "signIn"}
            onSelect={() => chooseWay("signIn")}
            icon={LogIn}
            label={t("join.signIn")}
            hint={t("join.signInHint")}
          />
          <ChoiceCard
            name="way"
            checked={way === "code"}
            onSelect={() => chooseWay("code")}
            icon={KeyRound}
            label={t("join.useCode")}
            hint={t("join.useCodeHint")}
          />
        </div>
        {way === "scan" ? (
          <ScanToConnect />
        ) : way === "signIn" ? (
          <>
            <Input
              label={t("auth:account.login")}
              autoFocus
              autoComplete="username"
              placeholder={t("auth:account.loginPlaceholder")}
              value={login}
              onChange={(e) => {
                setLogin(e.target.value);
                setBranches(null);
              }}
              error={shown(errors.login)}
              disabled={connect.isPending}
            />
            <Input
              label={t("auth:account.password")}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={shown(errors.password)}
              disabled={connect.isPending}
            />
          </>
        ) : (
          <Input
            label={t("join.code")}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            maxLength={9}
            className="font-mono uppercase tracking-widest"
            placeholder="XXXX-XXXX"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            error={shown(errors.code)}
            disabled={connect.isPending}
          />
        )}
        {way !== "scan" && (
          <Input
            label={t("join.name")}
            hint={t("join.nameHint")}
            placeholder={t("join.namePlaceholder")}
            maxLength={60}
            value={deviceName}
            onChange={(e) => setDeviceName(e.target.value)}
            error={shown(errors.name)}
            disabled={connect.isPending}
          />
        )}
        {branches && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-body font-medium text-neutral-800">{t("join.branch")}</legend>
            <div role="radiogroup" aria-label={t("join.branch")} className="grid grid-cols-2 gap-3">
              {branches.map((b) => (
                <ChoiceCard
                  key={b.id}
                  name="branch"
                  checked={branchId === b.id}
                  onSelect={() => setBranchId(b.id)}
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
        {connect.isPending && (
          <div role="status" className="flex flex-col gap-1.5">
            <p className="text-body text-neutral-700">{download ? t("join.downloading") : t("join.connecting")}</p>
            <ProgressBar value={download?.done ?? 0} max={download?.total ?? 1} label={t("join.downloading")} />
          </div>
        )}
        {connect.error && (
          <p role="alert" className="rounded-lg bg-danger-50 px-4 py-2.5 text-body text-danger-700">
            {ipcErrorMessage(connect.error)}
          </p>
        )}
      </div>
    </StepFrame>
  );
}

/**
 * The QR code the owner scans: it opens the web app on their phone, where they name this computer,
 * choose its branch and approve with their PIN. Meanwhile this screen asks every 2 seconds; once
 * approved it joins and downloads by itself. A code lasts 10 minutes, then a new one is a click away.
 */
function ScanToConnect() {
  const { t } = useTranslation(["onboarding", "common"]);
  const queryClient = useQueryClient();
  // Never refetched by itself (a new link would replace the one on screen): only "Show a new QR code" asks again.
  const link = useQuery({
    queryKey: ["connect-link"],
    queryFn: () => window.api.startLink(),
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
  });
  const check = useQuery({
    queryKey: ["connect-link-check", link.data?.url],
    queryFn: () => window.api.checkLink(),
    enabled: !!link.data,
    retry: false,
    gcTime: 0,
    refetchInterval: (query) => (query.state.error || (query.state.data && !("waiting" in query.state.data)) ? false : 2000),
  });
  const download = useSyncStatus().data?.download;
  const joined = !!check.data && "joined" in check.data;
  const expired = !!check.data && "expired" in check.data;
  const error = link.error ?? check.error;

  React.useEffect(() => {
    // The shop is on this computer now: the app moves on to the login screen.
    if (joined) void queryClient.invalidateQueries({ queryKey: ["onboarding-status"] });
  }, [joined, queryClient]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-6 rounded-xl border border-neutral-200 p-5">
        <div className="relative size-44 shrink-0">
          {link.data ? (
            <QrCode
              value={link.data.url}
              label={t("join.qrLabel")}
              className={expired || error ? "size-full opacity-10" : "size-full"}
            />
          ) : (
            <Skeleton className="size-full" />
          )}
          {(expired || error) && (
            <div className="absolute inset-0 flex items-center justify-center">
              <Button type="button" size="sm" onClick={() => void link.refetch()} isLoading={link.isFetching}>
                {t("join.newCode")}
              </Button>
            </div>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-body font-medium text-neutral-900">{t("join.scanTitle")}</p>
          <ol className="flex list-decimal flex-col gap-1 ps-5 text-body text-neutral-600">
            <li>{t("join.scanStep1")}</li>
            <li>{t("join.scanStep2")}</li>
            <li>{t("join.scanStep3")}</li>
            <li>{t("join.scanStep4")}</li>
          </ol>
        </div>
      </div>
      {download ? (
        <div role="status" className="flex flex-col gap-1.5">
          <p className="text-body text-neutral-700">{t("join.downloading")}</p>
          <ProgressBar value={download.done} max={download.total} label={t("join.downloading")} />
        </div>
      ) : error ? (
        <p role="alert" className="rounded-lg bg-danger-50 px-4 py-2.5 text-body text-danger-700">
          {ipcErrorMessage(error)}
        </p>
      ) : (
        <p role="status" className="flex items-center gap-2 text-body text-neutral-500">
          {expired ? (
            t("join.expired")
          ) : (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden />
              {link.data ? t("join.waiting") : t("join.connecting")}
            </>
          )}
        </p>
      )}
    </div>
  );
}
