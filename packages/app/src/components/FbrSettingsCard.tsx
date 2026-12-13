import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Check, CircleAlert, CircleDashed, Copy, Loader2, X } from "lucide-react";
import { Button, Card, CardHeader, CardTitle, ConfirmDialog, Input, SkeletonCard, cn } from "@business-suite/ui";
import { FBR_TEST_SCENARIOS, type FbrTestResult, type FbrTestScenario } from "@business-suite/core/client";
import type { BusinessProfile, FbrSetup } from "@business-suite/core";
import type { FbrEnv, FbrMode } from "@business-suite/types";
import { QueryView } from "./QueryStates";
import { useHost } from "../lib/host";
import { useCopy } from "../lib/use-copy";
import { ipcErrorMessage } from "../lib/errors";
import { useErrorToast } from "../lib/use-error-toast";

const SETUP_KEY = ["fbr-setup"];

/**
 * Settings → FBR (plans/research/fbr-integration.md, step 3): the owner's steps to FBR Digital
 * Invoicing, each ticked when done. The keys live on the server, so the desktop app points online.
 */
export function FbrSettingsCard({ business }: { business: BusinessProfile }) {
  const { t } = useTranslation("settings");
  const { kind } = useHost();
  const query = useQuery({ queryKey: SETUP_KEY, queryFn: () => window.api.getFbrSetup(), enabled: kind === "web" });

  if (kind === "desktop")
    return (
      <Card className="flex flex-col gap-2">
        <CardHeader>
          <CardTitle>{t("fbr.title")}</CardTitle>
        </CardHeader>
        <p className="text-body text-neutral-700">{t("fbr.onlineOnly")}</p>
      </Card>
    );
  return (
    <QueryView query={query} loading={<SkeletonCard />}>
      {(setup) => <FbrSteps business={business} setup={setup} />}
    </QueryView>
  );
}

function FbrSteps({ business, setup }: { business: BusinessProfile; setup: FbrSetup }) {
  const { t } = useTranslation("settings");
  const shopReady = !!business.ntn?.trim() && !!business.province && business.salesTaxEnabled;
  const hasTestKey = !!setup.keys.sandbox;
  const passed = setup.tests.filter((r) => r.outcome === "passed").length;

  return (
    <Card className="flex flex-col gap-4">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>{t("fbr.title")}</CardTitle>
        <ModePill mode={setup.mode} />
      </CardHeader>
      <p className="text-body text-neutral-600">{t("fbr.intro")}</p>
      <ol className="flex flex-col divide-y divide-neutral-100">
        <Step n={1} done={shopReady} title={t("fbr.shop.title")}>
          <ShopDetails business={business} />
        </Step>
        <Step n={2} done={!!setup.serverAddress} title={t("fbr.address.title")}>
          <ServerAddress address={setup.serverAddress} />
        </Step>
        <Step n={3} done={hasTestKey} title={t("fbr.testKey.title")}>
          <KeyField env="sandbox" last4={setup.keys.sandbox} />
        </Step>
        <Step
          n={4}
          done={passed > 0}
          title={t("fbr.tests.title")}
          summary={setup.tests.length ? t("fbr.tests.summary", { passed, total: FBR_TEST_SCENARIOS.length }) : undefined}
        >
          <Readiness />
          <TestList results={setup.tests} canRun={shopReady && hasTestKey} />
        </Step>
        <Step n={5} done={!!setup.keys.live} title={t("fbr.liveKey.title")}>
          <KeyField env="live" last4={setup.keys.live} />
        </Step>
        <Step n={6} done={setup.mode === "live"} title={t("fbr.start.title")}>
          <StartSending setup={setup} shopReady={shopReady} />
        </Step>
      </ol>
    </Card>
  );
}

function ModePill({ mode }: { mode: FbrMode }) {
  const { t } = useTranslation("settings");
  return (
    <span
      className={cn(
        "rounded-full px-2.5 py-0.5 text-caption font-medium",
        mode === "live"
          ? "bg-success-50 text-success-700"
          : mode === "sandbox"
            ? "bg-warning-50 text-warning-800"
            : "bg-neutral-100 text-neutral-600",
      )}
    >
      {t(`fbr.mode.${mode}`)}
    </span>
  );
}

function Step({
  n,
  done,
  title,
  summary,
  children,
}: {
  n: number;
  done: boolean;
  title: string;
  summary?: string;
  children: React.ReactNode;
}) {
  const { t } = useTranslation("settings");
  return (
    <li className="flex gap-3 py-4 first:pt-0 last:pb-0">
      <span
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-caption font-semibold",
          done ? "bg-success-500 text-white" : "bg-neutral-100 text-neutral-600",
        )}
      >
        {done ? <Check className="h-4 w-4" aria-label={t("fbr.done")} /> : n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h3 className="text-body font-semibold text-neutral-900">{title}</h3>
          {summary && <span className="text-caption text-neutral-500">{summary}</span>}
        </div>
        {children}
      </div>
    </li>
  );
}

function ShopDetails({ business }: { business: BusinessProfile }) {
  const { t } = useTranslation(["settings", "common"]);
  const missing = [
    !business.ntn?.trim() && { text: t("settings:fbr.shop.noNtn"), to: "/settings/profile" },
    !business.province && { text: t("settings:fbr.shop.noProvince"), to: "/settings/tax" },
    !business.salesTaxEnabled && { text: t("settings:fbr.shop.noSalesTax"), to: "/settings/tax" },
  ].filter((m): m is { text: string; to: string } => !!m);
  if (!missing.length)
    return (
      <p className="text-body text-neutral-700">
        {t("settings:fbr.shop.ready", { ntn: business.ntn, province: t(`common:provinces.${business.province}`) })}
      </p>
    );
  return <FixList items={missing} />;
}

/** Things to fix, each with a link to where it's fixed. */
function FixList({ items }: { items: { text: string; to: string }[] }) {
  const { t } = useTranslation("settings");
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((m) => (
        <li key={m.text} className="flex items-start gap-2 text-body text-neutral-700">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning-600" aria-hidden="true" />
          <span>
            {m.text}{" "}
            <Link to={m.to} className="whitespace-nowrap font-medium text-accent-700 hover:underline">
              {t("fbr.shop.fix")}
            </Link>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** What FBR would refuse on real bills, with the way to fix each (checked again each time the page opens). */
function Readiness() {
  const { t } = useTranslation("settings");
  const query = useQuery({ queryKey: ["fbr-readiness"], queryFn: () => window.api.getFbrReadiness(), refetchOnMount: "always" });
  const r = query.data;
  if (!r) return null;
  const problems = [
    r.itemsWithoutHsCode > 0 && { text: t("fbr.ready.items", { count: r.itemsWithoutHsCode }), to: "/items?hs=missing" },
    r.customersWithoutTaxId > 0 && { text: t("fbr.ready.customers", { count: r.customersWithoutTaxId }), to: "/customers" },
    r.taxTypesWithoutSro.length > 0 && {
      text: t("fbr.ready.taxTypes", {
        count: r.taxTypesWithoutSro.length,
        names: r.taxTypesWithoutSro.map((x) => x.name).join(", "),
      }),
      to: "/settings/tax",
    },
  ].filter((p): p is { text: string; to: string } => !!p);
  if (!problems.length)
    return (
      <p className="flex items-center gap-2 text-body text-success-700">
        <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
        {t("fbr.ready.all")}
      </p>
    );
  return (
    <div className="flex flex-col gap-1.5 rounded-lg bg-warning-50 px-3 py-2.5">
      <p className="text-caption font-medium text-warning-800">{t("fbr.ready.title")}</p>
      <FixList items={problems} />
    </div>
  );
}

function ServerAddress({ address }: { address: string | null }) {
  const { t } = useTranslation("settings");
  const { copied, copy } = useCopy();
  if (!address) return <p className="text-body text-neutral-700">{t("fbr.address.missing")}</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <code className="select-all rounded bg-neutral-100 px-3 py-1.5 font-mono text-body text-neutral-900">{address}</code>
        <Button type="button" variant="outline" size="sm" onClick={() => copy(address)}>
          {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
          {copied ? t("fbr.address.copied") : t("fbr.address.copy")}
        </Button>
      </div>
      <p className="text-caption text-neutral-500">{t("fbr.address.hint")}</p>
    </div>
  );
}

/** Refreshes FBR's setup and the shop (whose FBR mode the bills follow). */
function useFbrSaved() {
  const queryClient = useQueryClient();
  return (setup: FbrSetup) => {
    queryClient.setQueryData(SETUP_KEY, setup);
    void queryClient.invalidateQueries({ queryKey: ["onboarding-status"] });
  };
}

function KeyField({ env, last4 }: { env: FbrEnv; last4: string | null }) {
  const { t } = useTranslation(["settings", "common"]);
  const saved = useFbrSaved();
  const showError = useErrorToast();
  const [editing, setEditing] = React.useState(false);
  const [key, setKey] = React.useState("");
  const [removing, setRemoving] = React.useState(false);
  const save = useMutation({
    mutationFn: () => window.api.saveFbrKey({ env, key }),
    onSuccess: (setup) => {
      saved(setup);
      setKey("");
      setEditing(false);
    },
  });
  const remove = useMutation({
    mutationFn: () => window.api.removeFbrKey(env),
    onSuccess: (setup) => {
      saved(setup);
      setRemoving(false);
    },
    onError: (e) => showError(e),
  });

  if (last4 && !editing)
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-body text-neutral-700">{t("settings:fbr.key.saved", { last4 })}</span>
        <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
          {t("settings:fbr.key.replace")}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setRemoving(true)}>
          {t("settings:fbr.key.remove")}
        </Button>
        <ConfirmDialog
          open={removing}
          onOpenChange={(open) => !open && !remove.isPending && setRemoving(false)}
          title={t(`settings:fbr.key.removeTitle.${env}`)}
          description={t(`settings:fbr.key.removeText.${env}`)}
          confirmLabel={t("settings:fbr.key.remove")}
          tone="danger"
          onConfirm={() => remove.mutate()}
          isLoading={remove.isPending}
        />
      </div>
    );
  return (
    <form
      className="flex max-w-xl flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Input
        label={t(`settings:fbr.key.label.${env}`)}
        hint={t(`settings:fbr.key.hint.${env}`)}
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={key}
        onChange={(e) => {
          setKey(e.target.value);
          save.reset();
        }}
        error={save.error ? ipcErrorMessage(save.error) : undefined}
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm" isLoading={save.isPending} disabled={!key.trim()}>
          {save.isPending ? t("settings:fbr.key.checking") : t("settings:fbr.key.save")}
        </Button>
        {editing && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={save.isPending}>
            {t("common:cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}

const TEST_ICON = {
  passed: <Check className="h-4 w-4 text-success-600" aria-hidden="true" />,
  failed: <X className="h-4 w-4 text-danger-600" aria-hidden="true" />,
  "no-answer": <CircleAlert className="h-4 w-4 text-warning-600" aria-hidden="true" />,
} as const;

function TestList({ results, canRun }: { results: FbrTestResult[]; canRun: boolean }) {
  const { t } = useTranslation("settings");
  const queryClient = useQueryClient();
  const showError = useErrorToast();
  const [running, setRunning] = React.useState<FbrTestScenario | null>(null);
  const byScenario = new Map(results.map((r) => [r.scenario, r]));

  /** One test after another (FBR's sandbox takes them one at a time); stops at the first that can't run. */
  async function run(scenarios: readonly FbrTestScenario[]) {
    try {
      for (const scenario of scenarios) {
        setRunning(scenario);
        const result = await window.api.runFbrTest(scenario);
        queryClient.setQueryData<FbrSetup>(
          SETUP_KEY,
          (setup) => setup && { ...setup, tests: [...setup.tests.filter((r) => r.scenario !== scenario), result] },
        );
      }
    } catch (error) {
      showError(error);
    } finally {
      setRunning(null);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-caption text-neutral-500">{canRun ? t("fbr.tests.hint") : t("fbr.tests.needs")}</p>
      <ul className="flex flex-col divide-y divide-neutral-100 rounded-lg border border-neutral-200">
        {FBR_TEST_SCENARIOS.map((scenario) => {
          const result = byScenario.get(scenario);
          return (
            <li key={scenario} className="flex items-start gap-3 px-3 py-2.5">
              <span className="mt-0.5">
                {running === scenario ? (
                  <Loader2 className="h-4 w-4 animate-spin text-neutral-500" aria-hidden="true" />
                ) : result ? (
                  TEST_ICON[result.outcome]
                ) : (
                  <CircleDashed className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                )}
              </span>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="text-body text-neutral-900">
                  <span className="font-mono text-caption text-neutral-500">{scenario}</span> {t(`fbr.tests.cases.${scenario}`)}
                </span>
                {result && result.outcome !== "passed" && (
                  <span className="whitespace-pre-line text-caption text-danger-700">{result.message}</span>
                )}
                {result && <span className="sr-only">{t(`fbr.tests.outcome.${result.outcome}`)}</span>}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={!canRun || running != null}
                onClick={() => void run([scenario])}
              >
                {result && result.outcome !== "passed" ? t("fbr.tests.again") : t("fbr.tests.run")}
              </Button>
            </li>
          );
        })}
      </ul>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        disabled={!canRun || running != null}
        isLoading={running != null}
        onClick={() => void run(FBR_TEST_SCENARIOS)}
      >
        {t("fbr.tests.runAll")}
      </Button>
    </div>
  );
}

function StartSending({ setup, shopReady }: { setup: FbrSetup; shopReady: boolean }) {
  const { t } = useTranslation("settings");
  const saved = useFbrSaved();
  const [confirm, setConfirm] = React.useState<FbrMode | null>(null);
  const setMode = useMutation({
    mutationFn: (mode: FbrMode) => window.api.setFbrMode({ mode }),
    onSuccess: (next) => {
      saved(next);
      setConfirm(null);
    },
  });
  const live = setup.mode === "live";
  // Stopping goes back to testing when a test key is still saved.
  const stopTo: FbrMode = setup.keys.sandbox ? "sandbox" : "off";

  return (
    <div className="flex flex-col gap-2">
      <p className="text-body text-neutral-700">{live ? t("fbr.start.on") : t("fbr.start.hint")}</p>
      <Button
        type="button"
        variant={live ? "outline" : "primary"}
        size="sm"
        className="self-start"
        disabled={!live && !(shopReady && setup.keys.live)}
        onClick={() => setConfirm(live ? stopTo : "live")}
      >
        {live ? t("fbr.start.stop") : t("fbr.start.start")}
      </Button>
      <ConfirmDialog
        open={confirm != null}
        onOpenChange={(open) => {
          if (open || setMode.isPending) return;
          setConfirm(null);
          setMode.reset();
        }}
        title={live ? t("fbr.start.stopTitle") : t("fbr.start.startTitle")}
        description={live ? t("fbr.start.stopText") : t("fbr.start.startText")}
        confirmLabel={live ? t("fbr.start.stop") : t("fbr.start.start")}
        tone={live ? "danger" : "default"}
        onConfirm={() => confirm && setMode.mutate(confirm)}
        isLoading={setMode.isPending}
        error={setMode.error ? ipcErrorMessage(setMode.error) : null}
      />
    </div>
  );
}
