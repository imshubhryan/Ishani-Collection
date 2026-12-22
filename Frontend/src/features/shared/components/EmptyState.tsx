import type { ReactElement, ReactNode } from "react";
import { Button } from "./Button";

export interface EmptyStateProps {
  eyebrow?: string;
  title: string;
  description: string;
  actionLabel?: string;
  actionTo?: string;
  onAction?: () => void;
  secondarySlot?: ReactNode;
}

export function EmptyState({
  eyebrow = "Ishani Collection",
  title,
  description,
  actionLabel,
  actionTo,
  onAction,
  secondarySlot,
}: EmptyStateProps): ReactElement {
  return (
    <div className="ic-state-box">
      <p className="ic-eyebrow">{eyebrow}</p>
      <h2 className="ic-state-title">{title}</h2>
      <p className="ic-state-copy">{description}</p>

      {(actionLabel && (actionTo || onAction)) || secondarySlot ? (
        <div className="ic-state-actions">
          {actionLabel && actionTo ? (
            <Button variant="primary" to={actionTo}>
              {actionLabel}
            </Button>
          ) : null}
          {actionLabel && !actionTo && onAction ? (
            <Button variant="primary" onClick={onAction}>
              {actionLabel}
            </Button>
          ) : null}
          {secondarySlot}
        </div>
      ) : null}
    </div>
  );
}
