import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button, Input, Modal } from "@business-suite/ui";
import { ipcErrorMessage } from "../lib/errors";
import { formatTimeLabel } from "../lib/date-range";
import { now } from "@business-suite/types";

/**
 * Add a till to a branch (plans/research/sync-engine.md, B5): the owner confirms with their PIN and
 * gets a one-time code (10 minutes) to type on the new computer, which then joins this branch.
 */
export function AddTillModal({ branch, onClose }: { branch: { id: string; name: string } | null; onClose: () => void }) {
  const { t } = useTranslation("settings");
  const [pin, setPin] = React.useState("");
  const [time, setTime] = React.useState(now);
  const create = useMutation({ mutationFn: () => window.api.createPairingCode({ branchId: branch!.id, pin }) });
  const code = create.data;
  const expired = code != null && time >= code.expiresAt;

  React.useEffect(() => {
    if (!code) return;
    const timer = setInterval(() => setTime(now()), 1000);
    return () => clearInterval(timer);
  }, [code]);

  function close() {
    setPin("");
    create.reset();
    onClose();
  }

  return (
    <Modal
      open={branch != null}
      onOpenChange={(open) => !open && !create.isPending && close()}
      title={t("branches.addTill.title", { branch: branch?.name ?? "" })}
      description={code ? undefined : t("branches.addTill.description")}
      footer={
        code ? (
          <>
            {expired && (
              <Button variant="secondary" onClick={() => create.mutate()} isLoading={create.isPending}>
                {t("branches.addTill.newCode")}
              </Button>
            )}
            <Button onClick={close}>{t("branches.addTill.done")}</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={close} disabled={create.isPending}>
              {t("branches.addTill.cancel")}
            </Button>
            <Button type="submit" form="add-till" isLoading={create.isPending} disabled={pin.length < 4}>
              {t("branches.addTill.create")}
            </Button>
          </>
        )
      }
    >
      {code ? (
        <div className="flex flex-col gap-4">
          <p
            aria-live="polite"
            className={`select-all rounded-lg bg-neutral-50 py-4 text-center font-mono text-display font-semibold tracking-widest ${expired ? "text-neutral-400 line-through" : "text-neutral-900"}`}
          >
            {code.code}
          </p>
          <p className="text-center text-caption text-neutral-500">
            {expired
              ? t("branches.addTill.expired")
              : t("branches.addTill.validUntil", {
                  time: formatTimeLabel(code.expiresAt),
                  minutes: Math.max(1, Math.ceil((code.expiresAt - time) / 60_000)),
                })}
          </p>
          <ol className="flex list-decimal flex-col gap-1 ps-5 text-body text-neutral-700">
            <li>{t("branches.addTill.step1")}</li>
            <li>{t("branches.addTill.step2")}</li>
            <li>{t("branches.addTill.step3", { branch: branch?.name ?? "" })}</li>
          </ol>
        </div>
      ) : (
        <form
          id="add-till"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (pin.length >= 4) create.mutate();
          }}
          className="flex flex-col gap-3"
        >
          <Input
            label={t("branches.addTill.pin")}
            type="password"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            error={create.error ? ipcErrorMessage(create.error) : undefined}
          />
        </form>
      )}
    </Modal>
  );
}
