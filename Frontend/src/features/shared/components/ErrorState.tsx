import type { ReactElement } from "react";
import { Button } from "./Button";

export interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  homeFallback?: boolean;
}

export function ErrorState({
  title = "Unable to load this section",
  message,
  onRetry,
  retryLabel = "Try again",
  homeFallback = false,
}: ErrorStateProps): ReactElement {
  return (
    <div className="ic-state-box ic-state-error" role="alert">
      <p className="ic-eyebrow">Notice</p>
      <h2 className="ic-state-title">{title}</h2>
      <p className="ic-state-copy">{message}</p>
      {onRetry || homeFallback ? (
        <div className="ic-state-actions">
          {onRetry ? (
            <Button variant="primary" onClick={onRetry}>
              {retryLabel}
            </Button>
          ) : null}
          {homeFallback ? (
            <Button variant="secondary" to="/">
              Return Home
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
