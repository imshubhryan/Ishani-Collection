import type { ReactElement, ReactNode } from "react";

export type BadgeVariant =
  | "neutral"
  | "primary"
  | "accent"
  | "sale"
  | "success"
  | "error"
  | "warning";

export interface BadgeProps {
  variant?: BadgeVariant;
  children: ReactNode;
  className?: string;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: "ic-badge",
  primary: "ic-badge ic-badge-primary",
  accent: "ic-badge ic-badge-accent",
  sale: "ic-badge ic-badge-sale",
  success: "ic-badge ic-badge-success",
  error: "ic-badge ic-badge-error",
  warning: "ic-badge ic-badge-warning",
};

export function Badge({
  variant = "neutral",
  children,
  className,
}: BadgeProps): ReactElement {
  return (
    <span className={[VARIANT_CLASSES[variant], className ?? ""].filter(Boolean).join(" ")}>
      {children}
    </span>
  );
}
