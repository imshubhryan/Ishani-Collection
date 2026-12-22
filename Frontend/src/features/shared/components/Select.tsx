import type { ReactElement, SelectHTMLAttributes } from "react";
import { AppIcon } from "./AppIcon";

export interface SelectOption {
  label: string;
  value: string;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  id: string;
  label?: string;
  options: readonly SelectOption[];
  helperText?: string;
  error?: string;
  containerClassName?: string;
}

export function Select({
  id,
  label,
  options,
  helperText,
  error,
  containerClassName,
  className,
  ...rest
}: SelectProps): ReactElement {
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

      <div className="ic-select-wrap">
        <select
          id={id}
          className={["ic-select", className ?? ""].filter(Boolean).join(" ")}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          {...rest}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <span className="ic-select-caret" aria-hidden="true">
          <AppIcon name="arrow-down-s-line" size={16} />
        </span>
      </div>

      {helperText && !error ? (
        <p id={`${id}-help`} className="ic-helper">{helperText}</p>
      ) : null}

      {error ? (
        <p id={`${id}-error`} className="ic-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
