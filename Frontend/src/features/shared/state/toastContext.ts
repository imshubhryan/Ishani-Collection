import { createContext, useContext } from "react";

export type ToastTone = "info" | "success" | "error";

export interface ToastActionOptions {
  actionLabel?: string;
  onAction?: () => void;
}

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
}

export interface ToastContextValue {
  showToast: (message: string, tone?: ToastTone, options?: ToastActionOptions) => void;
  dismissToast: (id: number) => void;
}

export const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      showToast: () => {},
      dismissToast: () => {},
    };
  }
  return ctx;
}
