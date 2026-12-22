import type { ButtonHTMLAttributes, ReactElement, ReactNode } from "react";
import { Link } from "react-router-dom";

export type ButtonVariant = "primary" | "secondary" | "text";
export type ButtonSize = "sm" | "md" | "lg";

interface SharedButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
  children: ReactNode;
}

type ActionButtonProps = SharedButtonProps &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
    to?: undefined;
    loading?: boolean;
  };

interface LinkButtonProps extends SharedButtonProps {
  to: string;
  ariaLabel?: string;
  onClick?: () => void;
}

export type ButtonProps = ActionButtonProps | LinkButtonProps;

const buildClassName = (
  variant: ButtonVariant,
  size: ButtonSize,
  fullWidth: boolean,
  extra?: string
): string => {
  const variantClass =
    variant === "primary"
      ? "ic-btn-primary"
      : variant === "secondary"
        ? "ic-btn-secondary"
        : "ic-btn-text";
  const sizeClass =
    size === "sm" ? "ic-btn-sm" : size === "lg" ? "ic-btn-lg" : "";
  return [
    "ic-btn",
    variantClass,
    sizeClass,
    fullWidth ? "ic-btn-full" : "",
    extra ?? "",
  ]
    .filter(Boolean)
    .join(" ");
};

export function Button(props: ButtonProps): ReactElement {
  const {
    variant = "primary",
    size = "md",
    fullWidth = false,
    className,
    children,
  } = props;

  const classes = buildClassName(variant, size, fullWidth, className);

  if ("to" in props && typeof props.to === "string") {
    return (
      <Link
        to={props.to}
        className={classes}
        aria-label={props.ariaLabel}
        onClick={props.onClick}
      >
        {children}
      </Link>
    );
  }

  const {
    variant: _variant,
    size: _size,
    fullWidth: _fullWidth,
    className: _className,
    children: _children,
    loading = false,
    disabled = false,
    type = "button",
    ...rest
  } = props;

  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className="ic-btn-spinner" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}
