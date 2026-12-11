import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Camera, CheckCircle2, Loader2, SwitchCamera, XCircle } from "lucide-react";
import { Button, Modal, cn } from "@business-suite/ui";
import { barcodeReader } from "../lib/barcode-reader";

/**
 * Scanning with the device's own camera (plans/research/camera-scanning.md): a phone, a tablet or
 * a laptop's webcam stands in for a barcode gun. One piece, used wherever a code can be typed.
 */

/** Same code again only after it has been out of view this long (holding an item up adds it once). */
const SAME_CODE_GAP_MS = 1500;
/** Time between reads; fast enough to feel instant, light on a phone's battery. */
const READ_EVERY_MS = 150;
/** Still no picture after this long: say so (a permission question left open, a stuck camera) instead of spinning on. */
const SLOW_START_MS = 15_000;

type CameraState = "starting" | "slow" | "ready" | "insecure" | "denied" | "none" | "busy" | "failed";

/**
 * What the screen did with a code: false = no item has it; a sentence = why it can't be used here
 * (e.g. not sold at this branch). Either way the scanner says so and keeps looking. Anything else is done.
 */
export type CameraCodeHandler = (code: string) => CodeOutcome | Promise<CodeOutcome>;
type CodeOutcome = boolean | string | void;

/**
 * Whether to offer the camera: when there is one. On a page that isn't secure (plain http on the
 * shop's network) the browser hides the camera, so the button stays and says how to get it.
 */
function useHasCamera(): boolean {
  const { data = false } = useQuery({
    queryKey: ["device", "has-camera"],
    queryFn: async () =>
      !window.isSecureContext ||
      (!!navigator.mediaDevices?.getUserMedia &&
        (await navigator.mediaDevices.enumerateDevices()).some((d) => d.kind === "videoinput")),
    staleTime: Infinity,
  });
  return data;
}

/** The camera button plus its scanner. `continuous` keeps the camera open for item after item (the register). */
export function CameraScanButton({
  onCode,
  continuous,
  onOpenChange,
  className,
}: {
  onCode: CameraCodeHandler;
  continuous?: boolean;
  /** Lets a screen pause its own shortcuts while the camera is open. */
  onOpenChange?: (open: boolean) => void;
  className?: string;
}) {
  const { t } = useTranslation("common");
  const [open, setOpen] = React.useState(false);
  if (!useHasCamera()) return null;

  function change(next: boolean) {
    setOpen(next);
    onOpenChange?.(next);
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className={cn("shrink-0", className)}
        onClick={() => change(true)}
        aria-label={t("camera.open")}
        title={t("camera.open")}
      >
        <Camera className="h-5 w-5" aria-hidden="true" />
      </Button>
      <Modal
        open={open}
        onOpenChange={change}
        title={t("camera.title")}
        description={t(continuous ? "camera.hintMany" : "camera.hint")}
      >
        <CameraView onCode={onCode} continuous={!!continuous} onDone={() => change(false)} />
      </Modal>
    </>
  );
}

/** The camera and its reading, without the button and window (the phone-scanner page shows it full width). */
export function CameraView({
  onCode,
  continuous,
  onDone,
}: {
  onCode: CameraCodeHandler;
  continuous: boolean;
  onDone: () => void;
}) {
  const { t } = useTranslation("common");
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const [state, setState] = React.useState<CameraState>("starting");
  const [cameras, setCameras] = React.useState<string[]>([]);
  /** The camera asked for (null = the back camera); changing it restarts the camera. */
  const [cameraId, setCameraId] = React.useState<string | null>(null);
  /** The camera actually running: kept out of state, as noting it must not restart the camera mid-scan. */
  const activeId = React.useRef<string | null>(null);
  const [last, setLast] = React.useState<{ code: string; result: ScanResult } | null>(null);
  // The latest handlers without restarting the camera on every render.
  const handlers = React.useRef({ onCode, onDone });
  handlers.current = { onCode, onDone };

  React.useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastCode = "";
    let lastSeenAt = 0;

    async function start() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return setState("insecure");
      const slow = setTimeout(() => !stopped && setState((s) => (s === "starting" ? "slow" : s)), SLOW_START_MS);
      try {
        setState("starting");
        const [reader, media] = await Promise.all([
          barcodeReader(),
          navigator.mediaDevices.getUserMedia({
            audio: false,
            video: cameraId ? { deviceId: { exact: cameraId } } : { facingMode: { ideal: "environment" } },
          }),
        ]);
        const video = videoRef.current;
        // Closed while the camera was starting: nobody else will stop it.
        if (stopped || !video) return media.getTracks().forEach((track) => track.stop());
        stream = media;
        video.srcObject = media;
        await video.play();
        // Names and ids are only filled in once the camera is allowed.
        const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
        if (stopped) return;
        setCameras(all.map((d) => d.deviceId));
        activeId.current = media.getVideoTracks()[0]?.getSettings().deviceId ?? null;
        setState("ready");

        const tick = async () => {
          if (stopped) return;
          const [code] = video.readyState >= 2 ? await reader.read(video).catch(() => []) : [];
          const now = Date.now();
          if (code && !stopped) {
            const fresh = code !== lastCode || now - lastSeenAt > SAME_CODE_GAP_MS;
            lastCode = code;
            lastSeenAt = now;
            if (fresh) {
              navigator.vibrate?.(60);
              const result = await lookUp(handlers.current.onCode, code);
              if (stopped) return;
              lastSeenAt = Date.now();
              if (result.kind === "done" && !continuous) return handlers.current.onDone();
              setLast({ code, result });
            }
          }
          timer = setTimeout(() => void tick(), READ_EVERY_MS);
        };
        void tick();
      } catch (err) {
        if (!stopped) setState(cameraState(err));
      } finally {
        clearTimeout(slow);
      }
    }

    void start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [cameraId, continuous]);

  const problem = state !== "starting" && state !== "ready";
  return (
    <div className="flex flex-col gap-3">
      {/* Phones: a tall picture, as camera apps show it. */}
      <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-neutral-900 max-md:aspect-[3/4] max-md:rounded-2xl">
        <video ref={videoRef} muted playsInline className={cn("h-full w-full object-cover", problem && "hidden")} />
        {state === "ready" && (
          // Where to hold the code; reading isn't limited to it.
          <div
            className="pointer-events-none absolute inset-x-[12%] top-1/2 h-1/3 -translate-y-1/2 rounded-lg border-2 border-white/80"
            aria-hidden="true"
          />
        )}
        {state === "starting" && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="h-8 w-8 text-white motion-safe:animate-spin" aria-label={t("loading")} />
          </div>
        )}
        {problem && (
          <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-6 text-center">
            <p className="text-body font-medium text-white">{t(`camera.${state}`)}</p>
            <p className="text-caption text-neutral-300">{t(`camera.${state}Hint`)}</p>
          </div>
        )}
      </div>
      <p role="status" className="flex min-h-6 items-center gap-2 text-body">
        {last &&
          (last.result.kind === "done" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-success-600" aria-hidden="true" />
          ) : (
            <XCircle className="h-4 w-4 shrink-0 text-danger-600" aria-hidden="true" />
          ))}
        {last && (
          <span className="text-neutral-800">
            {last.result.kind === "problem" ? last.result.message : t(`camera.${last.result.kind}`, { code: last.code })}
          </span>
        )}
      </p>
      <div className="flex justify-between gap-2">
        {cameras.length > 1 ? (
          <Button
            variant="outline"
            onClick={() => setCameraId(cameras[(cameras.indexOf(activeId.current ?? "") + 1) % cameras.length]!)}
          >
            <SwitchCamera className="h-4 w-4" aria-hidden="true" />
            {t("camera.switch")}
          </Button>
        ) : (
          <span />
        )}
        <Button variant={continuous ? "primary" : "outline"} onClick={onDone}>
          {t(continuous ? "done" : "cancel")}
        </Button>
      </div>
    </div>
  );
}

type ScanResult = { kind: "done" | "notFound" | "lookupFailed" } | { kind: "problem"; message: string };

async function lookUp(onCode: CameraCodeHandler, code: string): Promise<ScanResult> {
  try {
    const outcome = await onCode(code);
    if (typeof outcome === "string") return { kind: "problem", message: outcome };
    return { kind: outcome === false ? "notFound" : "done" };
  } catch {
    return { kind: "lookupFailed" }; // e.g. the web app lost its connection; the camera keeps reading.
  }
}

function cameraState(err: unknown): CameraState {
  const name = (err as { name?: string })?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "none";
  if (name === "NotReadableError" || name === "AbortError") return "busy";
  return "failed";
}
