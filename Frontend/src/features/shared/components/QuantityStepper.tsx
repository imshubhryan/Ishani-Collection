import type { ReactElement } from "react";

export interface QuantityStepperProps {
  value: number;
  onChange: (nextValue: number) => void;
  min: number;
  max: number;
  step: number;
  unitShort: "m" | "pc";
  label?: string;
  disabled?: boolean;
}

const roundToStep = (val: number, step: number): number => {
  const factor = step < 1 ? 10 : 1;
  return Math.round(val * factor) / factor;
};

export function QuantityStepper({
  value,
  onChange,
  min,
  max,
  step,
  unitShort,
  label = "Quantity",
  disabled = false,
}: QuantityStepperProps): ReactElement {
  const canDecrease = !disabled && value - step >= min - 0.001;
  const canIncrease = !disabled && value + step <= max + 0.001;

  const formattedValue =
    unitShort === "m" ? `${value.toFixed(1)} m` : `${Math.round(value)} pc`;

  return (
    <div className="ic-stepper-wrap">
      <div
        className="ic-stepper"
        role="group"
        aria-label={`${label}: ${formattedValue}`}
      >
        <button
          type="button"
          className="ic-stepper-btn"
          aria-label={`Decrease ${label.toLowerCase()} by ${step} ${unitShort}`}
          disabled={!canDecrease}
          onClick={() => onChange(Math.max(min, roundToStep(value - step, step)))}
        >
          &minus;
        </button>

        <span className="ic-stepper-value" aria-live="polite">
          {formattedValue}
        </span>

        <button
          type="button"
          className="ic-stepper-btn"
          aria-label={`Increase ${label.toLowerCase()} by ${step} ${unitShort}`}
          disabled={!canIncrease}
          onClick={() => onChange(Math.min(max, roundToStep(value + step, step)))}
        >
          +
        </button>
      </div>
    </div>
  );
}
