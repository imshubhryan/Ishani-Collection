import { useEffect, useRef, useState, type ReactElement } from "react";
import type { LegalDocSlug } from "./LegalConsentModal";

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleAccountsId {
  initialize: (config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
    ux_mode?: "popup" | "redirect";
    itp_support?: boolean;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      theme?: "outline" | "filled_black" | "filled_blue";
      size?: "large" | "medium" | "small";
      text?: "signin_with" | "signup_with" | "continue_with";
      width?: number;
    }
  ) => void;
}

interface WindowWithGoogle extends Window {
  google?: {
    accounts?: {
      id?: GoogleAccountsId;
    };
  };
}

interface GoogleSignInButtonProps {
  onCredential: (idToken: string) => void;
  onError?: (message: string) => void;
  disabled?: boolean;
  consentReady?: boolean;
  showDisclosure?: boolean;
  onOpenLegalModal?: (slug: LegalDocSlug, triggerEl: HTMLElement | null) => void;
  onRequireConsent?: () => void;
}

const GSI_SCRIPT_SRC = "https://accounts.google.com/gsi/client";

export function GoogleSignInButton({
  onCredential,
  onError,
  disabled = false,
  consentReady = true,
  showDisclosure = true,
  onOpenLegalModal,
  onRequireConsent,
}: GoogleSignInButtonProps): ReactElement {
  const clientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ?? "";
  const containerRef = useRef<HTMLDivElement | null>(null);
  const callbackRef = useRef(onCredential);
  const errorCallbackRef = useRef(onError);
  const initializedClientIdRef = useRef<string | null>(null);
  const [scriptError, setScriptError] = useState<string | null>(null);

  useEffect(() => {
    callbackRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    errorCallbackRef.current = onError;
  }, [onError]);

  useEffect(() => {
    if (!clientId || !containerRef.current) {
      return;
    }

    let cancelled = false;
    let lastWidth = 0;

    const renderGoogleButton = (): void => {
      if (cancelled || !containerRef.current) {
        return;
      }
      const gsi = (window as WindowWithGoogle).google?.accounts?.id;
      if (!gsi) {
        return;
      }
      const measured = Math.floor(
        containerRef.current.clientWidth ||
          containerRef.current.parentElement?.clientWidth ||
          360
      );
      const buttonWidth = Math.max(240, Math.min(400, measured));
      if (
        Math.abs(buttonWidth - lastWidth) <= 2 &&
        containerRef.current.childElementCount > 0
      ) {
        return;
      }
      lastWidth = buttonWidth;

      if (initializedClientIdRef.current !== clientId) {
        gsi.initialize({
          client_id: clientId,
          ux_mode: "popup",
          itp_support: true,
          callback: (response: GoogleCredentialResponse) => {
            if (response.credential) {
              callbackRef.current(response.credential);
            } else {
              errorCallbackRef.current?.(
                "Google Sign-In was cancelled or did not return a credential."
              );
            }
          },
        });
        initializedClientIdRef.current = clientId;
      }

      containerRef.current.innerHTML = "";
      gsi.renderButton(containerRef.current, {
        theme: "outline",
        size: "large",
        text: "continue_with",
        width: buttonWidth,
      });
    };

    const observer =
      typeof ResizeObserver !== "undefined" && containerRef.current
        ? new ResizeObserver(() => {
            renderGoogleButton();
          })
        : null;
    if (observer && containerRef.current) {
      observer.observe(containerRef.current);
    }

    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GSI_SCRIPT_SRC}"]`
    );

    if ((window as WindowWithGoogle).google?.accounts?.id) {
      renderGoogleButton();
      return () => {
        cancelled = true;
        observer?.disconnect();
      };
    }

    if (existing) {
      existing.addEventListener("load", renderGoogleButton);
      return () => {
        cancelled = true;
        observer?.disconnect();
        existing.removeEventListener("load", renderGoogleButton);
      };
    }

    const script = document.createElement("script");
    script.src = GSI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = renderGoogleButton;
    script.onerror = () => {
      if (!cancelled) {
        setScriptError("Could not load Google Sign-In right now.");
      }
    };
    document.head.appendChild(script);

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [clientId]);

  const renderDisclosure = (): ReactElement => (
    <p className="ic-google-consent-note">
      By continuing with Google, you agree to our{" "}
      <button
        type="button"
        className="ic-consent-inline-link"
        onClick={(e) => onOpenLegalModal?.("terms", e.currentTarget)}
      >
        Terms &amp; Conditions
      </button>{" "}
      and{" "}
      <button
        type="button"
        className="ic-consent-inline-link"
        onClick={(e) => onOpenLegalModal?.("privacy-policy", e.currentTarget)}
      >
        Privacy Policy
      </button>
      .
    </p>
  );

  if (!clientId) {
    return (
      <div className="ic-google-wrap">
        <button
          type="button"
          className="ic-btn ic-btn-secondary ic-btn-full"
          disabled
          title="Set VITE_GOOGLE_CLIENT_ID in Frontend/.env to enable Google Sign-In"
        >
          Continue with Google (Configure VITE_GOOGLE_CLIENT_ID)
        </button>
        {showDisclosure ? renderDisclosure() : null}
      </div>
    );
  }

  if (scriptError) {
    return (
      <div className="ic-google-wrap">
        <p className="ic-field-error" role="alert">
          {scriptError}
        </p>
        {showDisclosure ? renderDisclosure() : null}
      </div>
    );
  }

  return (
    <div className="ic-google-wrap">
      <div
        className="ic-google-slot"
        style={{
          position: "relative",
          opacity: disabled ? 0.6 : 1,
          pointerEvents: disabled ? "none" : "auto",
        }}
      >
        <div ref={containerRef} />
        {!consentReady && onRequireConsent ? (
          <button
            type="button"
            className="ic-google-consent-gate"
            aria-label="Review and accept Terms & Conditions and Privacy Policy before continuing with Google"
            onClick={onRequireConsent}
          />
        ) : null}
      </div>
      {showDisclosure ? renderDisclosure() : null}
    </div>
  );
}
