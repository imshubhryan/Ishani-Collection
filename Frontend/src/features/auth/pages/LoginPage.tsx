import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAppDispatch } from "../../../app/hooks";
import { Button } from "../../shared/components/Button";
import { Input } from "../../shared/components/Input";
import { AuthSplitLayout } from "../components/AuthSplitLayout";
import { GoogleSignInButton } from "../components/GoogleSignInButton";
import { LegalConsentModal, type LegalDocSlug } from "../components/LegalConsentModal";
import { PasswordField } from "../components/PasswordField";
import { sanitizeRedirectPath } from "../../cart/utils/checkoutDraft";
import { authService } from "../services/auth.service";
import { googleSignIn, loginUser } from "../state/authSlice";

interface LoginLocationState {
  from?: string;
  notice?: string;
}

export function LoginPage(): ReactElement {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const routeState = (location.state as LoginLocationState | null) ?? {};
  const redirectTarget = sanitizeRedirectPath(routeState.from);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [termsConsent, setTermsConsent] = useState<{ accepted: boolean; version: string | null }>({
    accepted: false,
    version: null,
  });
  const [privacyConsent, setPrivacyConsent] = useState<{ accepted: boolean; version: string | null }>({
    accepted: false,
    version: null,
  });
  const [activeLegalModal, setActiveLegalModal] = useState<LegalDocSlug | null>(null);
  const [googleConsentToken, setGoogleConsentToken] = useState<string | null>(null);
  const [pendingGoogleIdToken, setPendingGoogleIdToken] = useState<string | null>(null);
  const modalTriggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!termsConsent.accepted || !privacyConsent.accepted) {
      setGoogleConsentToken(null);
      return;
    }
    let active = true;
    void authService
      .issueConsentToken({
        termsAccepted: true,
        privacyPolicyAccepted: true,
        termsVersion: termsConsent.version,
        privacyPolicyVersion: privacyConsent.version,
        source: "login_page_google",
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
  }, [termsConsent.accepted, privacyConsent.accepted, termsConsent.version, privacyConsent.version]);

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
    const nextTermsAccepted = slug === "terms" ? true : termsConsent.accepted;
    const nextPrivacyAccepted = slug === "privacy-policy" ? true : privacyConsent.accepted;
    if (slug === "terms") {
      setTermsConsent({ accepted: true, version });
    } else {
      setPrivacyConsent({ accepted: true, version });
    }
    if (pendingGoogleIdToken) {
      if (!nextTermsAccepted) {
        setActiveLegalModal("terms");
        return;
      }
      if (!nextPrivacyAccepted) {
        setActiveLegalModal("privacy-policy");
        return;
      }
    }
    closeLegalModal();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password) {
      setError("Please enter both your email and password.");
      return;
    }

    setLoading(true);
    const result = await dispatch(
      loginUser({ email: normalizedEmail, password })
    );
    setLoading(false);

    if (loginUser.fulfilled.match(result)) {
      const destination =
        result.payload.role === "admin"
          ? routeState.from?.startsWith("/admin")
            ? routeState.from
            : "/admin"
          : redirectTarget;
      navigate(destination, { replace: true });
      return;
    }

    if (result.payload?.code === "EMAIL_NOT_VERIFIED") {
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
          notice: "We sent a new code to your email.",
        },
      });
      return;
    }

    setError(result.payload?.message ?? "Invalid email or password.");
  };

  const handleGoogleCredential = useCallback(
    async (idToken: string, overrideConsentToken?: string): Promise<void> => {
      setError(null);
      setLoading(true);
      const tokenToSend = overrideConsentToken ?? googleConsentToken;
      const result = await dispatch(
        googleSignIn({
          idToken,
          ...(tokenToSend ? { consentToken: tokenToSend } : {}),
          consentInitiated: true,
          consentSource: "login_page_google",
        })
      );
      setLoading(false);

      if (googleSignIn.fulfilled.match(result)) {
        setPendingGoogleIdToken(null);
        const destination =
          result.payload.role === "admin"
            ? routeState.from?.startsWith("/admin")
              ? routeState.from
              : "/admin"
            : redirectTarget;
        navigate(destination, { replace: true });
        return;
      }

      if (result.payload?.code === "CONSENT_REQUIRED") {
        setPendingGoogleIdToken(idToken);
        setError("Please review and accept our Terms & Conditions and Privacy Policy to create your account.");
        openLegalModal(termsConsent.accepted ? "privacy-policy" : "terms", null);
        return;
      }

      setPendingGoogleIdToken(null);
      setError(result.payload?.message ?? "Google sign in failed.");
    },
    [dispatch, googleConsentToken, navigate, redirectTarget, routeState.from, termsConsent.accepted]
  );

  useEffect(() => {
    if (pendingGoogleIdToken && googleConsentToken) {
      void handleGoogleCredential(pendingGoogleIdToken, googleConsentToken);
    }
  }, [pendingGoogleIdToken, googleConsentToken, handleGoogleCredential]);

  return (
    <AuthSplitLayout ariaLabelledBy="login-title" className="ic-auth-split-login">
      <header className="ic-card-header">
        <p className="ic-eyebrow-ruled">Member Sign In</p>
        <h1 id="login-title" className="ic-card-title">
          Access Your Account
        </h1>
        <p className="ic-card-subtitle">
          Access your saved fabrics, custom yardage orders, and account settings.
        </p>
      </header>

      <form className="ic-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        {routeState.notice ? (
          <div className="ic-alert ic-alert-success" role="status">
            {routeState.notice}
          </div>
        ) : null}

        {error ? (
          <div className="ic-alert ic-alert-error" role="alert">
            {error}
          </div>
        ) : null}

        <Input
          id="login-email"
          label="Email address"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Enter your email address"
          disabled={loading}
          required
        />

        <PasswordField
          id="login-password"
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          placeholder="Enter your password"
          disabled={loading}
        />

        <div className="ic-row-between">
          <span />
          <Link to="/forgot-password" className="ic-link">
            Forgot password?
          </Link>
        </div>

        <Button type="submit" variant="primary" fullWidth loading={loading}>
          {loading ? "Signing in..." : "Sign In \u2192"}
        </Button>
      </form>

      <div className="ic-divider">or</div>

      <GoogleSignInButton
        onCredential={(token) => void handleGoogleCredential(token)}
        onError={(msg) => setError(msg)}
        disabled={loading}
        consentReady={true}
        showDisclosure={false}
        onOpenLegalModal={openLegalModal}
      />

      <LegalConsentModal
        slug={activeLegalModal}
        alreadyAccepted={
          activeLegalModal === "terms"
            ? termsConsent.accepted
            : activeLegalModal === "privacy-policy"
              ? privacyConsent.accepted
              : false
        }
        onClose={closeLegalModal}
        onAccept={handleAcceptLegalDoc}
      />

      <footer className="ic-card-footer">
        <span>
          New to Ishani Collection?{" "}
          <Link to="/register" state={{ from: redirectTarget }} className="ic-link">
            Create an account
          </Link>
        </span>
      </footer>
    </AuthSplitLayout>
  );
}
