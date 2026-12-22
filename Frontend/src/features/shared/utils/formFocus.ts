export function focusFirstInvalidField(form: HTMLFormElement | null): void {
  if (!form) return;
  const firstInvalid = form.querySelector<HTMLElement>(
    '[aria-invalid="true"], input:invalid, select:invalid, textarea:invalid'
  );
  firstInvalid?.focus();
}
