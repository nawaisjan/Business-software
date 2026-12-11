import * as React from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Loader2, Smartphone } from "lucide-react";
import { Button, Modal, cn } from "@business-suite/ui";
import { QrCode } from "./QrCode";
import { useSyncStatus } from "./ConnectionStatus";
import { ipcErrorMessage } from "../lib/errors";

/**
 * A phone as the register's wireless scanner (plans/research/camera-scanning.md, step 2): the till
 * shows a QR code, the phone opens it and scans with its camera, and each code arrives here as if
 * the scanner gun had read it. Codes travel through the shop's server, so the till must be online.
 */

export type PhoneScannerState =
  | { status: "off" }
  | { status: "starting" }
  | { status: "waiting" | "connected"; url: string; lastCode: string | null }
  | { status: "failed"; message: string };

/** Online tills (desktop joined to the shop, or the browser) can take a phone. */
export function usePhoneScannerAvailable(): boolean {
  const mode = useSyncStatus().data?.mode;
  return mode === "online" || mode === "browser";
}

/** The session and its receive loop; ends when the register closes. */
export function usePhoneScanner(onCode: (code: string) => unknown) {
  const [state, setState] = React.useState<PhoneScannerState>({ status: "off" });
  const handler = React.useRef(onCode);
  handler.current = onCode;
  // The running session: its id, and a flag its loop checks to stop.
  const running = React.useRef<{ id: string; stopped: boolean } | null>(null);

  const stop = React.useCallback(() => {
    const session = running.current;
    running.current = null;
    if (session) {
      session.stopped = true;
      void window.api.stopPhoneScanner(session.id).catch(() => undefined);
    }
    setState({ status: "off" });
  }, []);

  const start = React.useCallback(async () => {
    stop();
    setState({ status: "starting" });
    let session: { id: string; stopped: boolean };
    try {
      const started = await window.api.startPhoneScanner();
      session = { id: started.id, stopped: false };
      running.current = session;
      setState({ status: "waiting", url: started.url, lastCode: null });
    } catch (err) {
      return setState({ status: "failed", message: ipcErrorMessage(err) });
    }

    let failures = 0;
    while (!session.stopped) {
      try {
        const answer = await window.api.receivePhoneScans(session.id);
        if (session.stopped) break;
        failures = 0;
        if ("ended" in answer) {
          running.current = null;
          setState({ status: "failed", message: "ended" });
          break;
        }
        const last = answer.codes.at(-1) ?? null;
        setState((s) =>
          "url" in s ? { status: answer.phoneConnected ? "connected" : "waiting", url: s.url, lastCode: last ?? s.lastCode } : s,
        );
        for (const code of answer.codes) await handler.current(code);
      } catch {
        // The internet dropped for a moment: ask again, a little later each time.
        failures += 1;
        await new Promise((resolve) => setTimeout(resolve, Math.min(2_000 * failures, 15_000)));
      }
    }
  }, [stop]);

  React.useEffect(() => stop, [stop]);
  return { state, start, stop };
}

/** The QR code while waiting, then "Phone connected" with the latest scan. */
export function PhoneScannerDialog({
  open,
  onOpenChange,
  scanner,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scanner: ReturnType<typeof usePhoneScanner>;
}) {
  const { t } = useTranslation("pos");
  const { state, start, stop } = scanner;
  const close = () => onOpenChange(false);

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t("phone.title")} description={t("phone.hint")}>
      <div className="flex flex-col items-center gap-4 text-center">
        {(state.status === "starting" || state.status === "off") && (
          <Loader2 className="my-16 h-8 w-8 text-neutral-400 motion-safe:animate-spin" aria-label={t("common:loading")} />
        )}
        {state.status === "waiting" && (
          <>
            <QrCode value={state.url} label={t("phone.qrLabel")} className="h-56 w-56" />
            <p className="text-body text-neutral-700">{t("phone.waiting")}</p>
          </>
        )}
        {state.status === "connected" && (
          <div className="flex flex-col items-center gap-2 py-6">
            <CheckCircle2 className="h-10 w-10 text-success-600" aria-hidden="true" />
            <p className="text-headline text-neutral-900">{t("phone.connected")}</p>
            <p className="text-body text-neutral-600">
              {state.lastCode ? t("phone.lastScan", { code: state.lastCode }) : t("phone.connectedHint")}
            </p>
          </div>
        )}
        {state.status === "failed" && (
          <div role="alert" className="flex flex-col items-center gap-1 py-6">
            <p className="text-body font-medium text-neutral-900">
              {state.message === "ended" ? t("phone.ended") : t("phone.failed")}
            </p>
            <p className="text-caption text-neutral-600">{state.message === "ended" ? t("phone.endedHint") : state.message}</p>
          </div>
        )}
      </div>
      <div className="mt-6 flex justify-between gap-2">
        {state.status === "waiting" || state.status === "connected" ? (
          <Button
            variant="outline"
            onClick={() => {
              stop();
              close();
            }}
          >
            {t("phone.stop")}
          </Button>
        ) : (
          <span />
        )}
        {state.status === "failed" ? (
          <Button onClick={() => void start()}>{t("phone.tryAgain")}</Button>
        ) : (
          <Button variant={state.status === "connected" ? "primary" : "outline"} onClick={close}>
            {t(state.status === "connected" ? "phone.keepScanning" : "common:cancel")}
          </Button>
        )}
      </div>
    </Modal>
  );
}

/** Next to the search while a phone is the scanner: shows it's on, and reopens the dialog. */
export function PhoneScannerChip({
  scanner,
  onOpen,
  className = "h-12 w-12",
}: {
  scanner: ReturnType<typeof usePhoneScanner>;
  onOpen: () => void;
  className?: string;
}) {
  const { t } = useTranslation("pos");
  const { status } = scanner.state;
  if (status !== "waiting" && status !== "connected") return null;
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      className={cn("shrink-0", className)}
      onClick={onOpen}
      aria-label={t(status === "connected" ? "phone.chipConnected" : "phone.chipWaiting")}
      title={t(status === "connected" ? "phone.chipConnected" : "phone.chipWaiting")}
    >
      <span className="relative">
        <Smartphone className="h-5 w-5" aria-hidden="true" />
        <span
          className={`absolute -end-1 -top-1 h-2.5 w-2.5 rounded-full ring-2 ring-white ${status === "connected" ? "bg-success-500" : "bg-warning-500"}`}
          aria-hidden="true"
        />
      </span>
    </Button>
  );
}

/**
 * For screens without a menu (Purchase): one button beside the camera button. It shows the QR code
 * the first time, then stays as the chip while the phone is on. Hidden when the till is offline.
 */
export function PhoneScanButton({ onCode }: { onCode: (code: string) => unknown }) {
  const { t } = useTranslation("pos");
  const available = usePhoneScannerAvailable();
  const scanner = usePhoneScanner(onCode);
  const [open, setOpen] = React.useState(false);
  if (!available) return null;
  const on = scanner.state.status === "waiting" || scanner.state.status === "connected";
  return (
    <>
      {on ? (
        <PhoneScannerChip scanner={scanner} onOpen={() => setOpen(true)} className="" />
      ) : (
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="shrink-0"
          onClick={() => {
            setOpen(true);
            if (scanner.state.status !== "starting") void scanner.start();
          }}
          aria-label={t("menu.phoneScanner")}
          title={t("menu.phoneScanner")}
        >
          <Smartphone className="h-5 w-5" aria-hidden="true" />
        </Button>
      )}
      <PhoneScannerDialog open={open} onOpenChange={setOpen} scanner={scanner} />
    </>
  );
}
