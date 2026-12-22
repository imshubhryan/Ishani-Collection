import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAppDispatch } from "../../../app/hooks";
import { sanitizeRedirectPath } from "../../cart/utils/checkoutDraft";
import { ApiError } from "../../shared/api/apiClient";
import { getPublicContentPage } from "../../shared/api/publicStore.service";
import { Button } from "../../shared/components/Button";
import { Input } from "../../shared/components/Input";
import { AuthSplitLayout } from "../components/AuthSplitLayout";
import { GoogleSignInButton } from "../components/GoogleSignInButton";
import { deriveCmsVersion, LegalConsentModal, type LegalDocSlug } from "../components/LegalConsentModal";
import { PasswordField } from "../components/PasswordField";
import { authService } from "../services/auth.service";
import { googleSignIn } from "../state/authSlice";

export function RegisterPage(): ReactElement {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const routeState = (location.state as { from?: string } | null) ?? {};
  const redirectTarget = sanitizeRedirectPath(routeState.from);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [termsVersion, setTermsVersion] = useState<string | null>(null);
  const [privacyVersion, setPrivacyVersion] = useState<string | null>(null);
  const [activeLegalModal, setActiveLegalModal] = useState<LegalDocSlug | null>(null);
  const [googleConsentToken, setGoogleConsentToken] = useState<string | null>(null);
  const modalTriggerRef = useRef<HTMLElement | null>(null);
  const googleInFlightRef = useRef(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      getPublicContentPage("terms"),
      getPublicContentPage("privacy-policy"),
    ]).then(([termsRes, privacyRes]) => {
      if (!active) return;
      if (termsRes.status === "fulfilled" && termsRes.value) {
        setTermsVersion((prev) => prev ?? deriveCmsVersion(termsRes.value!));
      }
      if (privacyRes.status === "fulfilled" && privacyRes.value) {
        setPrivacyVersion((prev) => prev ?? deriveCmsVersion(privacyRes.value!));
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!consentAccepted) {
      setGoogleConsentToken(null);
      return;
    }
    setFieldErrors((prev) => {
      if (!prev.termsAccepted) return prev;
      const next = { ...prev };
      delete next.termsAccepted;
      return next;
    });
    let active = true;
    void authService
      .issueConsentToken({
        termsAccepted: true,
        privacyPolicyAccepted: true,
        termsVersion: termsVersion ?? undefined,
        privacyPolicyVersion: privacyVersion ?? undefined,
        source: "register_page_google",
      })
      .then((res) => {
        if (active) setGoogleConsentToken(res.consentToken);
      })
      .catch(() => {
        if (active) setGoogleConsentToken(null);
      });
    return () => {
      active = false;
    };
  }, [consentAccepted, termsVersion, privacyVersion]);

  const openLegalModal = (slug: LegalDocSlug, triggerEl: HTMLElement | null): void => {
    modalTriggerRef.current = triggerEl;
    setActiveLegalModal(slug);
  };

  const closeLegalModal = (): void => {
    setActiveLegalModal(null);
    const target = modalTriggerRef.current;
    if (target) {
      requestAnimationFrame(() => target.focus());
    }
  };

  const handleAcceptLegalDoc = (slug: LegalDocSlug, version: string | null): void => {
    if (slug === "terms") {
      if (version) setTermsVersion(version);
    } else if (version) {
      setPrivacyVersion(version);
    }
    setConsentAccepted(true);
    closeLegalModal();
  };

  const handleConsentCheckboxChange = (checked: boolean): void => {
    setConsentAccepted(checked);
    if (checked && fieldErrors.termsAccepted) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next.termsAccepted;
        return next;
      });
    }
  };
  const [error, setError] = useState<string | null>(null);
  const [isEmailExists, setIsEmailExists] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(null);
    setIsEmailExists(false);
    setFieldErrors({});

    if (password.trim().length === 0 || password.length < 8 || password.length > 72) {
      setFieldErrors({
        password: ["Password must be 8 to 72 characters and not only whitespace."],
      });
      return;
    }

    if (!consentAccepted) {
      setFieldErrors({
        termsAccepted: ["Please accept the Terms & Conditions and Privacy Policy to continue."],
      });
      return;
    }

    setLoading(true);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      await authService.register({
        name: name.trim(),
        email: normalizedEmail,
        password,
        termsAccepted: true,
        privacyPolicyAccepted: true,
        termsVersion: termsVersion ?? undefined,
        privacyPolicyVersion: privacyVersion ?? undefined,
      });
      sessionStorage.setItem("ishani_verify_email", normalizedEmail);
      sessionStorage.setItem(
        "ishani_verify_otp_cooldown_until",
        String(Date.now() + 60_000)
      );
      navigate(`/verify-email?email=${encodeURIComponent(normalizedEmail)}`, {
        state: {
          email: normalizedEmail,
          justSent: true,
          from: redirectTarget,
          notice:
            "Account created. Enter the 6-digit verification code sent to your email.",
        },
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        if (err.code === "EMAIL_EXISTS" || err.status === 409) {
          setIsEmailExists(true);
        }
        if (err.errors) {
          setFieldErrors(err.errors);
        }
      } else {
        setError("Unable to create account right now. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleCredential = useCallback(
    async (idToken: string): Promise<void> => {
      if (googleInFlightRef.current) {
        return;
      }

      googleInFlightRef.current = true;
      setError(null);
      setLoading(true);
      try {
        const result = await dispatch(
          googleSignIn({
            idToken,
            ...(googleConsentToken ? { consentToken: googleConsentToken } : {}),
            consentInitiated: true,
            consentSource: "google_oauth",
          })
        );

        if (googleSignIn.fulfilled.match(result)) {
          const destination =
            result.payload.role === "admin"
              ? routeState.from?.startsWith("/admin")
                ? routeState.from
                : "/admin"
              : redirectTarget;
          navigate(destination, { replace: true });
          return;
        }

        setError(result.payload?.message ?? "Google sign up failed.");
      } catch (err) {
        if (err instanceof ApiError) {
          setError(err.message);
        } else {
          setError("Google sign up failed. Please try again.");
        }
      } finally {
        googleInFlightRef.current = false;
        setLoading(false);
      }
    },
    [
      dispatch,
      googleConsentToken,
      navigate,
      redirectTarget,
      routeState.from,
    ]
  );

  return (
    <AuthSplitLayout ariaLabelledBy="register-title">
      <header className="ic-card-header">
        <p className="ic-eyebrow-ruled">New Member Registration</p>
        <h1 id="register-title" className="ic-card-title">
          Create your account
        </h1>
        <p className="ic-card-subtitle">
          Save favourite fabrics, track cut lengths, and speed through checkout.
        </p>
      </header>

      <form className="ic-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        {error ? (
          <div className="ic-alert ic-alert-error" role="alert">
            <span>{error}</span>
            {isEmailExists ? (
              <p style={{ margin: "var(--space-2) 0 0" }}>
                Already registered?{" "}
                <Link to="/login" state={{ from: redirectTarget }} className="ic-link">
                  Log in
                </Link>
                , or{" "}
                <Link to="/verify-email" state={{ from: redirectTarget }} className="ic-link">
                  verify your email
                </Link>
                .
              </p>
            ) : null}
          </div>
        ) : null}

        <Input
          id="register-name"
          label="Full name"
          type="text"
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Enter your full name"
          error={fieldErrors.name?.[0]}
          disabled={loading}
          required
        />

        <Input
          id="register-email"
          label="Email address"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Enter your email address"
          error={fieldErrors.email?.[0]}
          disabled={loading}
          required
        />

        <PasswordField
          id="register-password"
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          placeholder="Create a secure password"
          helperText="Use 8 to 72 characters. Avoid spaces-only passwords."
          error={fieldErrors.password?.[0]}
          disabled={loading}
        />

        <div className="ic-consent-field">
          <div className="ic-consent-row">
            <input
              id="register-terms-consent"
              type="checkbox"
              className="ic-consent-checkbox"
              checked={consentAccepted}
              onChange={(e) => handleConsentCheckboxChange(e.target.checked)}
              disabled={loading}
            />
            <label htmlFor="register-terms-consent" className="ic-consent-label">
              I agree to the{" "}
              <button
                type="button"
                className="ic-consent-inline-link"
                onClick={(e) => openLegalModal("terms", e.currentTarget)}
              >
                Terms &amp; Conditions
              </button>{" "}
              and{" "}
              <button
                type="button"
                className="ic-consent-inline-link"
                onClick={(e) => openLegalModal("privacy-policy", e.currentTarget)}
              >
                Privacy Policy
              </button>
              .
            </label>
          </div>
          {fieldErrors.termsAccepted?.[0] ? (
            <p className="ic-field-error" role="alert">
              {fieldErrors.termsAccepted[0]}
            </p>
          ) : null}
        </div>

        <Button type="submit" variant="primary" fullWidth loading={loading}>
          {loading ? "Creating account..." : "Create Account"}
        </Button>
      </form>

      <div className="ic-divider">or</div>

      <GoogleSignInButton
        onCredential={(token) => void handleGoogleCredential(token)}
        onError={(msg) => setError(msg)}
        disabled={loading}
        consentReady={true}
        onOpenLegalModal={openLegalModal}
      />

      <LegalConsentModal
        slug={activeLegalModal}
        alreadyAccepted={consentAccepted}
        onClose={closeLegalModal}
        onAccept={handleAcceptLegalDoc}
      />

      <footer className="ic-card-footer">
        <span>
          Already have an account?{" "}
          <Link to="/login" state={{ from: redirectTarget }} className="ic-link">
            Sign in
          </Link>
        </span>
      </footer>
    </AuthSplitLayout>
  );
}
