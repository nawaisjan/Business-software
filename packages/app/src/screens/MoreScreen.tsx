import * as React from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Building2, ChevronRight, Download, KeyRound, LogOut, Share, SquarePlus, type LucideIcon } from "lucide-react";
import { BottomSheet, Card } from "@business-suite/ui";
import { hasPermission } from "@business-suite/core/client";
import { PageHeader } from "../components/PageHeader";
import { ChangePinModal } from "../components/PinDialogs";
import { useSessionStore } from "../lib/session-store";
import { useHost } from "../lib/host";
import { NAV_ITEMS, SETTINGS_ITEM } from "../lib/nav-items";
import { useWorkingBranch } from "../lib/working-branch";
import { isAppleMobile, isInstalled, promptInstall, useInstallPrompt } from "../lib/install-app";

/** The phone tabs' own places; everything else is listed here. */
const IN_TABS = new Set(["/", "/customers", "/suppliers", "/sales", "/items"]);

/**
 * The phone's "More" tab (plans/research/mobile-web.md): every other place in the app, then the
 * account (branch, PIN, install, log out). On wider screens the side menu shows the same.
 */
export function MoreScreen() {
  const { t } = useTranslation(["nav", "common", "auth"]);
  const user = useSessionStore((s) => s.user);
  const logout = useSessionStore((s) => s.logout);
  const branch = useWorkingBranch();
  const { kind } = useHost();
  const installEvent = useInstallPrompt((s) => s.event);
  const [changePinOpen, setChangePinOpen] = React.useState(false);
  const [iosStepsOpen, setIosStepsOpen] = React.useState(false);

  const places = [...NAV_ITEMS, SETTINGS_ITEM].filter(
    (item) => !IN_TABS.has(item.to) && hasPermission(user?.role, item.permission),
  );
  const canInstall = kind === "web" && !isInstalled() && (!!installEvent || isAppleMobile());

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t("nav:more")} />
      {places.length > 0 && (
        <Card className="overflow-hidden p-0">
          <ul className="divide-y divide-neutral-100">
            {places.map((item) => (
              <li key={item.to}>
                <Row icon={item.icon} label={t(`nav:${item.labelKey}`)} to={item.to} />
              </li>
            ))}
          </ul>
        </Card>
      )}
      {user && (
        <Card className="overflow-hidden p-0">
          <div className="px-4 py-3">
            <p className="text-body font-medium text-neutral-900">{user.name}</p>
            <p className="text-caption text-neutral-500">
              {branch.name ? t("common:branch.workingAt", { branch: branch.name }) : t(`settings:staff.roleLabels.${user.role}`)}
            </p>
          </div>
          <ul className="divide-y divide-neutral-100 border-t border-neutral-100">
            {branch.others.map((b) => (
              <li key={b.id}>
                <Row
                  icon={Building2}
                  label={t("common:branch.switchTo", { branch: b.name })}
                  onClick={() => branch.switchTo(b.id)}
                />
              </li>
            ))}
            <li>
              <Row icon={KeyRound} label={t("auth:changePin.title")} onClick={() => setChangePinOpen(true)} />
            </li>
            {canInstall && (
              <li>
                <Row
                  icon={Download}
                  label={t("common:install.title")}
                  hint={t("common:install.hint")}
                  onClick={() => (installEvent ? void promptInstall() : setIosStepsOpen(true))}
                />
              </li>
            )}
            <li>
              <Row icon={LogOut} label={t("common:logOut")} onClick={() => void logout()} />
            </li>
          </ul>
        </Card>
      )}
      <ChangePinModal open={changePinOpen} onClose={() => setChangePinOpen(false)} />
      <BottomSheet open={iosStepsOpen} onOpenChange={setIosStepsOpen} title={t("common:install.title")}>
        <ol className="flex flex-col gap-3 px-2 pb-4 text-body text-neutral-800">
          <Step n={1} icon={Share} text={t("common:install.iosShare")} />
          <Step n={2} icon={SquarePlus} text={t("common:install.iosAdd")} />
          <Step n={3} text={t("common:install.iosConfirm")} />
        </ol>
      </BottomSheet>
    </div>
  );
}

/** One line of the list: a place (link) or an action (button), 52 px tall for a thumb. */
function Row({
  icon: Icon,
  label,
  hint,
  to,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  hint?: string;
  to?: string;
  onClick?: () => void;
}) {
  const body = (
    <>
      <Icon className="h-5 w-5 shrink-0 text-neutral-500" aria-hidden="true" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{label}</span>
        {hint && <span className="text-caption text-neutral-500">{hint}</span>}
      </span>
      {to && <ChevronRight className="h-4 w-4 shrink-0 text-neutral-400 rtl:rotate-180" aria-hidden="true" />}
    </>
  );
  const className =
    "flex min-h-[3.25rem] w-full items-center gap-3 px-4 py-2 text-start text-body text-neutral-900 hover:bg-neutral-50";
  return to ? (
    <Link to={to} className={className}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={className}>
      {body}
    </button>
  );
}

function Step({ n, icon: Icon, text }: { n: number; icon?: LucideIcon; text: string }) {
  return (
    <li className="flex items-center gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-50 text-caption font-semibold text-accent-700">
        {n}
      </span>
      <span className="flex-1">{text}</span>
      {Icon && <Icon className="h-5 w-5 shrink-0 text-neutral-500" aria-hidden="true" />}
    </li>
  );
}
