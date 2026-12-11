import * as React from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Loader2, Smartphone } from "lucide-react";
import { Button } from "@business-suite/ui";
import { CameraView } from "../components/CameraScanner";
import { ipcErrorMessage } from "../lib/errors";

type PageState =
  { status: "connecting" } | { status: "scanning" | "paused"; tillName: string } | { status: "ended"; message: string };

/**
 * The phone's side of "Phone as scanner" (plans/research/camera-scanning.md, step 2), opened from the
 * till's QR code: no sign-in, just the camera. Each code goes to that till's bill; the till beeps
 * and shows what was added.
 */
export function PhoneScanPage() {
  const { t } = useTranslation("pos");
  const { link = "" } = useParams();
  const [state, setState] = React.useState<PageState>({ status: "connecting" });

  // Tells the till the phone is here (it shows "Phone connected"), and learns the till's name.
  React.useEffect(() => {
    let cancelled = false;
    window.api
      .sendPhoneScan({ link })
      .then(({ tillName }) => !cancelled && setState({ status: "scanning", tillName }))
      .catch((err) => !cancelled && setState({ status: "ended", message: ipcErrorMessage(err) }));
    return () => {
      cancelled = true;
    };
  }, [link]);

  // Scanning item after item: keep the phone's screen on.
  const scanning = state.status === "scanning";
  React.useEffect(() => {
    if (!scanning) return;
    let lock: { release: () => Promise<void> } | null = null;
    const wakeLock = (navigator as { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } })
      .wakeLock;
    void wakeLock
      ?.request("screen")
      .then((l) => (lock = l))
      .catch(() => undefined);
    return () => void lock?.release().catch(() => undefined);
  }, [scanning]);

  async function send(code: string): Promise<boolean | string> {
    try {
      await window.api.sendPhoneScan({ link, code });
      return true;
    } catch (err) {
      const message = ipcErrorMessage(err);
      setState({ status: "ended", message });
      return message;
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-4 bg-neutral-50 p-4">
      <header className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent-50 text-accent-600">
          <Smartphone className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="flex min-w-0 flex-col">
          <h1 className="text-headline text-neutral-900">
            {"tillName" in state ? t("phonePage.title", { till: state.tillName }) : t("phone.title")}
          </h1>
          <p className="text-caption text-neutral-600">{t("phonePage.hint")}</p>
        </div>
      </header>

      {state.status === "connecting" && (
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-8 w-8 text-neutral-400 motion-safe:animate-spin" aria-label={t("common:loading")} />
        </div>
      )}
      {state.status === "scanning" && (
        <div className="rounded-lg bg-white p-4 shadow-card">
          <CameraView continuous onCode={send} onDone={() => setState({ status: "paused", tillName: state.tillName })} />
        </div>
      )}
      {state.status === "paused" && (
        <div className="flex flex-col items-center gap-3 rounded-lg bg-white p-6 text-center shadow-card">
          <p className="text-body font-medium text-neutral-900">{t("phonePage.paused")}</p>
          <p className="text-caption text-neutral-600">{t("phonePage.pausedHint")}</p>
          <Button onClick={() => setState({ status: "scanning", tillName: state.tillName })}>{t("phonePage.scanAgain")}</Button>
        </div>
      )}
      {state.status === "ended" && (
        <div role="alert" className="flex flex-col items-center gap-1 rounded-lg bg-white p-6 text-center shadow-card">
          <p className="text-body font-medium text-neutral-900">{t("phone.ended")}</p>
          <p className="text-caption text-neutral-600">{state.message}</p>
        </div>
      )}
    </main>
  );
}
