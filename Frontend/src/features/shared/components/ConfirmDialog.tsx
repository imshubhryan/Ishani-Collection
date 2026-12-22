import { useId, useRef, type ReactElement, type ReactNode } from "react";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { Button } from "./Button";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmDisabled?: boolean;
  confirmLoading?: boolean;
  hideConfirm?: boolean;
  onConfirm?: () => void;
  onClose: () => void;
  children?: ReactNode;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  confirmDisabled = false,
  confirmLoading = false,
  hideConfirm = false,
  onConfirm,
  onClose,
  children,
}: ConfirmDialogProps): ReactElement | null {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(open, panelRef, onClose);

  if (!open) {
    return null;
  }

  return (
    <div
      className="ic-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="ic-modal-panel"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="ic-row-between" style={{ marginBottom: "var(--space-3)" }}>
          <h2 id={titleId} className="ic-card-title" style={{ margin: 0 }}>
            {title}
          </h2>
          <Button variant="text" size="sm" onClick={onClose} aria-label="Close dialog">
            Close
          </Button>
        </div>

        {description ? (
          <p className="ic-card-subtitle" style={{ marginBottom: "var(--space-4)" }}>
            {description}
          </p>
        ) : null}

        {children ? <div style={{ marginBottom: "var(--space-5)" }}>{children}</div> : null}

        <div className="ic-modal-actions">
          <Button variant="secondary" size="sm" onClick={onClose}>
            {cancelLabel}
          </Button>
          {!hideConfirm && onConfirm ? (
            <Button
              variant="primary"
              size="sm"
              disabled={confirmDisabled}
              loading={confirmLoading}
              onClick={onConfirm}
            >
              {confirmLabel}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
