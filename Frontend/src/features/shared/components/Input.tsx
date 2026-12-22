import type { InputHTMLAttributes, ReactElement, ReactNode } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label?: string;
  helperText?: string;
  error?: string;
  rightSlot?: ReactNode;
  containerClassName?: string;
}

export function Input({
  id,
  label,
  helperText,
  error,
  rightSlot,
  containerClassName,
  className,
  ...rest
}: InputProps): ReactElement {
  const describedBy = error
    ? `${id}-error`
    : helperText
      ? `${id}-help`
      : undefined;

  return (
    <div className={["ic-field", containerClassName ?? ""].filter(Boolean).join(" ")}>
      {label ? (
        <label className="ic-label" htmlFor={id}>
          {label}
        </label>
      ) : null}

      <div className="ic-input-wrap">
        <input
          id={id}
          className={[
            "ic-input",
            rightSlot ? "has-toggle" : "",
            className ?? "",
          ]
            .filter(Boolean)
            .join(" ")}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          {...rest}
        />
        {rightSlot}
      </div>

      {helperText && !error ? (
        <p id={`${id}-help`} className="ic-helper">
          {helperText}
        </p>
      ) : null}

      {error ? (
        <p id={`${id}-error`} className="ic-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
