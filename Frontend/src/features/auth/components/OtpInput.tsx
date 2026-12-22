import { useRef, type ClipboardEvent, type KeyboardEvent, type ReactElement } from "react";

interface OtpInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  disabled?: boolean;
  idPrefix?: string;
}

const OTP_LENGTH = 6;
const FIRST_HALF = [0, 1, 2] as const;
const SECOND_HALF = [3, 4, 5] as const;

export function OtpInput({
  value,
  onChange,
  disabled = false,
  idPrefix = "otp-digit",
}: OtpInputProps): ReactElement {
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: OTP_LENGTH }, (_, idx) => value[idx] ?? "");

  const focusBox = (index: number): void => {
    const target = inputRefs.current[index];
    if (target) {
      target.focus();
      target.select();
    }
  };

  const updateDigit = (index: number, raw: string): void => {
    const cleaned = raw.replace(/\D/g, "");
    if (!cleaned) {
      const next = [...digits];
      next[index] = "";
      onChange(next.join(""));
      return;
    }

    if (cleaned.length > 1) {
      const merged = [...digits];
      for (let offset = 0; offset < cleaned.length && index + offset < OTP_LENGTH; offset += 1) {
        merged[index + offset] = cleaned[offset] ?? "";
      }
      onChange(merged.join("").slice(0, OTP_LENGTH));
      const nextFocus = Math.min(OTP_LENGTH - 1, index + cleaned.length);
      focusBox(nextFocus);
      return;
    }

    const next = [...digits];
    next[index] = cleaned;
    onChange(next.join(""));
    if (index < OTP_LENGTH - 1) {
      focusBox(index + 1);
    }
  };

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "Backspace" && !digits[index] && index > 0) {
      event.preventDefault();
      const next = [...digits];
      next[index - 1] = "";
      onChange(next.join(""));
      focusBox(index - 1);
      return;
    }

    if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      focusBox(index - 1);
      return;
    }

    if (event.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      event.preventDefault();
      focusBox(index + 1);
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLInputElement>): void => {
    event.preventDefault();
    const pasted = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, OTP_LENGTH);
    if (!pasted) {
      return;
    }
    onChange(pasted);
    focusBox(Math.min(OTP_LENGTH - 1, pasted.length - 1));
  };

  const renderDigit = (index: number): ReactElement => (
    <input
      key={index}
      id={`${idPrefix}-${index}`}
      ref={(el) => {
        inputRefs.current[index] = el;
      }}
      type="text"
      inputMode="numeric"
      autoComplete={index === 0 ? "one-time-code" : "off"}
      maxLength={6}
      disabled={disabled}
      value={digits[index]}
      aria-label={`Digit ${index + 1} of ${OTP_LENGTH}`}
      className="ic-otp-digit"
      onChange={(event) => updateDigit(index, event.target.value)}
      onKeyDown={(event) => handleKeyDown(index, event)}
      onPaste={handlePaste}
    />
  );

  return (
    <div className="ic-otp-group" role="group" aria-label="6-digit verification code">
      <div className="ic-otp-cluster">{FIRST_HALF.map(renderDigit)}</div>
      <span className="ic-otp-separator" aria-hidden="true">
        &ndash;
      </span>
      <div className="ic-otp-cluster">{SECOND_HALF.map(renderDigit)}</div>
    </div>
  );
}
