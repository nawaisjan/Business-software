import * as React from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, AlertTriangle, Info, X } from "lucide-react";
import { cn } from "../lib/cn";

export type ToastTone = "success" | "error" | "info";

export interface ToastAction {
  /** One verb, e.g. "Undo", "View", "Retry". */
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: ToastTone;
  action?: ToastAction;
  /** ms. Defaults: 5 s, 10 s with an action (Polaris accessibility rule), 8 s for errors. */
  duration?: number;
}

interface ToastItem extends Required<Pick<ToastOptions, "title" | "tone">> {
  id: number;
  description?: string;
  action?: ToastAction;
  duration: number;
}

export interface ToastApi {
  show: (options: ToastOptions) => number;
  success: (title: string, options?: Omit<ToastOptions, "title" | "tone">) => number;
  error: (title: string, options?: Omit<ToastOptions, "title" | "tone">) => number;
  info: (title: string, options?: Omit<ToastOptions, "title" | "tone">) => number;
  dismiss: (id: number) => void;
}

const ToastContext = React.createContext<ToastApi | null>(null);

/** Most recent toasts kept on screen; older ones are dropped. */
const MAX_VISIBLE = 3;

function defaultDuration(options: ToastOptions): number {
  if (options.duration != null) return options.duration;
  if (options.action) return 10_000;
  if (options.tone === "error") return 8_000;
  return 5_000;
}

export interface ToastProviderProps {
  children: React.ReactNode;
  /** Accessible name of the close button. */
  closeLabel?: string;
  /** Accessible name of the toast region. */
  regionLabel?: string;
}

/** Mount once near the app root; screens call useToast(). */
export function ToastProvider({ children, closeLabel = "Dismiss", regionLabel = "Notifications" }: ToastProviderProps) {
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const nextId = React.useRef(1);

  const dismiss = React.useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const show = React.useCallback((options: ToastOptions) => {
    const id = nextId.current++;
    const item: ToastItem = {
      id,
      title: options.title,
      description: options.description,
      tone: options.tone ?? "info",
      action: options.action,
      duration: defaultDuration(options),
    };
    setToasts((list) => [...list, item].slice(-MAX_VISIBLE));
    return id;
  }, []);

  const api = React.useMemo<ToastApi>(
    () => ({
      show,
      dismiss,
      success: (title, o) => show({ ...o, title, tone: "success" }),
      error: (title, o) => show({ ...o, title, tone: "error" }),
      info: (title, o) => show({ ...o, title, tone: "info" }),
    }),
    [show, dismiss],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {typeof document !== "undefined" &&
        createPortal(
          <section
            aria-label={regionLabel}
            className="pointer-events-none fixed bottom-4 end-4 z-[60] flex w-full max-w-sm flex-col gap-2 print:hidden"
          >
            {toasts.map((t) => (
              <ToastView key={t.id} toast={t} onDismiss={() => dismiss(t.id)} closeLabel={closeLabel} />
            ))}
          </section>,
          document.body,
        )}
    </ToastContext.Provider>
  );
}

const TONE_ICON = { success: CheckCircle2, error: AlertTriangle, info: Info } as const;
const TONE_ICON_CLASS = { success: "text-success-500", error: "text-danger-500", info: "text-info-500" } as const;

function ToastView({ toast, onDismiss, closeLabel }: { toast: ToastItem; onDismiss: () => void; closeLabel: string }) {
  const [paused, setPaused] = React.useState(false);
  const remaining = React.useRef(toast.duration);
  const startedAt = React.useRef(Date.now());
  const dismissRef = React.useRef(onDismiss);
  dismissRef.current = onDismiss;

  // Pauses while hovered or focused (so an Undo is never snatched away mid-reach).
  React.useEffect(() => {
    if (paused) return;
    startedAt.current = Date.now();
    const timer = window.setTimeout(() => dismissRef.current(), Math.max(remaining.current, 0));
    return () => {
      window.clearTimeout(timer);
      remaining.current -= Date.now() - startedAt.current;
    };
  }, [paused]);

  const Icon = TONE_ICON[toast.tone];
  return (
    <div
      role={toast.tone === "error" ? "alert" : "status"}
      aria-live={toast.tone === "error" ? "assertive" : "polite"}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="pointer-events-auto flex items-start gap-3 rounded-lg bg-neutral-900 px-4 py-3 text-white shadow-overlay animate-in fade-in slide-in-from-bottom-2"
    >
      <Icon className={cn("mt-0.5 h-5 w-5 shrink-0", TONE_ICON_CLASS[toast.tone])} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-body font-medium">{toast.title}</p>
        {toast.description && <p className="mt-0.5 text-caption text-neutral-300">{toast.description}</p>}
      </div>
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            // Close first: a second click (or the timer) can never run the action twice.
            onDismiss();
            toast.action!.onClick();
          }}
          className="shrink-0 rounded px-2 text-body font-semibold text-accent-300 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-300"
          style={{ minHeight: "2rem" }}
        >
          {toast.action.label}
        </button>
      )}
      <button
        type="button"
        aria-label={closeLabel}
        onClick={onDismiss}
        className="shrink-0 rounded p-1 text-neutral-400 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-300"
        style={{ minHeight: "2rem" }}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Show feedback after an action: toast.success("Payment saved", { action: { label: "Undo", onClick } }). */
export function useToast(): ToastApi {
  const ctx = React.useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}
