import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  ToastContext,
  type ToastActionOptions,
  type ToastItem,
  type ToastTone,
} from "../state/toastContext";

const TOAST_DURATION_MS = 3500;

export function ToastProvider({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<number, number>>(new Map());
  const nextIdRef = useRef(1);

  const clearTimer = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const dismissToast = useCallback(
    (id: number) => {
      clearTimer(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    },
    [clearTimer]
  );

  const showToast = useCallback(
    (message: string, tone: ToastTone = "info", options?: ToastActionOptions) => {
      const id = nextIdRef.current++;
      setToasts((prev) => {
        const duplicate = prev.find((t) => t.message === message && t.tone === tone);
        if (duplicate) {
          clearTimer(duplicate.id);
        }
        const filtered = prev.filter((t) => !(t.message === message && t.tone === tone));
        return [
          ...filtered.slice(-2),
          {
            id,
            message,
            tone,
            actionLabel: options?.actionLabel,
            onAction: options?.onAction,
          },
        ];
      });
      const duration = options?.onAction ? 6000 : TOAST_DURATION_MS;
      const timer = window.setTimeout(() => {
        dismissToast(id);
      }, duration);
      timersRef.current.set(id, timer);
    },
    [clearTimer, dismissToast]
  );

  return (
    <ToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
    </ToastContext.Provider>
  );
}

export function ToastViewport({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}): ReactElement {
  return (
    <div
      className="ic-toast-stack"
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      aria-relevant="additions"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`ic-toast ic-toast-${toast.tone}`}
          role={toast.tone === "error" ? "alert" : "status"}
        >
          <span className="ic-toast-message">{toast.message}</span>
          {toast.actionLabel && toast.onAction ? (
            <button
              type="button"
              className="ic-toast-action"
              onClick={() => {
                toast.onAction?.();
                onDismiss(toast.id);
              }}
            >
              {toast.actionLabel}
            </button>
          ) : null}
          <button
            type="button"
            className="ic-toast-close"
            aria-label="Dismiss notification"
            onClick={() => onDismiss(toast.id)}
          >
            &times;
          </button>
        </div>
      ))}
    </div>
  );
}
