import type { ReactElement, ReactNode } from "react";

export interface ChipProps {
  children: ReactNode;
  active?: boolean;
  onClick?: () => void;
  onRemove?: () => void;
  removeLabel?: string;
  className?: string;
}

export function Chip({
  children,
  active = false,
  onClick,
  onRemove,
  removeLabel = "Remove filter",
  className,
}: ChipProps): ReactElement {
  const classes = ["ic-chip", active ? "is-active" : "", className ?? ""]
    .filter(Boolean)
    .join(" ");

  if (onRemove) {
    return (
      <span className={classes}>
        <span>{children}</span>
        <button
          type="button"
          className="ic-chip-remove"
          aria-label={removeLabel}
          onClick={onRemove}
        >
          &times;
        </button>
      </span>
    );
  }

  return (
    <button
      type="button"
      className={classes}
      aria-pressed={active}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
