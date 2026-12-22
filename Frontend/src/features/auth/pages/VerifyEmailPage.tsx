import { useEffect, useState, type FormEvent, type ReactElement } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useAppDispatch } from "../../../app/hooks";
import ishaniLogo from "../../../assets/ishani-logo.png";
import { ApiError } from "../../shared/api/apiClient";
import { Button } from "../../shared/components/Button";
import { Input } from "../../shared/components/Input";
import { OtpInput } from "../components/OtpInput";
import { useCountdown } from "../hooks/useCountdown";
import { authService } from "../services/auth.service";
import { sanitizeRedirectPath } from "../../cart/utils/checkoutDraft";
import { verifyEmailOtp } from "../state/authSlice";

const VERIFY_EMAIL_KEY = "ishani_verify_email";
const VERIFY_COOLDOWN_KEY = "ishani_verify_otp_cooldown_until";

interface VerifyLocationState {
  email?: string;
  justSent?: boolean;
  from?: string;
  notice?: string;
}

const getInitialCooldownSeconds = (justSent?: boolean): number => {
  const raw = sessionStorage.getItem(VERIFY_COOLDOWN_KEY);
  if (raw) {
    const until = Number(raw);
    if (Number.isFinite(until) && until > Date.now()) {
      return Math.ceil((until - Date.now()) / 1000);
    }
  }
  if (justSent) {
    sessionStorage.setItem(VERIFY_COOLDOWN_KEY, String(Date.now() + 60_000));
    return 60;
  }
  return 0;
};

export function VerifyEmailPage(): ReactElement {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const routeState = (location.state as VerifyLocationState | null) ?? {};
  const urlEmail = searchParams.get("email")?.trim().toLowerCase() ?? "";
  const storedEmail = sessionStorage.getItem(VERIFY_EMAIL_KEY)?.trim().toLowerCase() ?? "";
  const resolvedInitialEmail =
    urlEmail || routeState.email?.trim().toLowerCase() || storedEmail || "";

  const [activeEmail, setActiveEmail] = useState(resolvedInitialEmail);
  const [emailInput, setEmailInput] = useState(resolvedInitialEmail);
  const [otp, setOtp] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(
    routeState.notice ?? null
  );

  const { secondsLeft, restart } = useCountdown(
    getInitialCooldownSeconds(routeState.justSent)
  );

  useEffect(() => {
    if (activeEmail) {
      sessionStorage.setItem(VERIFY_EMAIL_KEY, activeEmail);
      if (searchParams.get("email") !== activeEmail) {
        setSearchParams({ email: activeEmail }, { replace: true });
      }
    }
  }, [activeEmail, searchParams, setSearchParams]);

  const startCooldown = (): void => {
    sessionStorage.setItem(VERIFY_COOLDOWN_KEY, String(Date.now() + 60_000));
    restart(60);
  };

  const handleSendInitialOtp = async (
    event: FormEvent<HTMLFormElement>
  ): Promise<void> => {
    event.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const trimmedEmail = emailInput.trim().toLowerCase();
    if (!trimmedEmail) {
      setError("Please enter your email address.");
      return;
    }

    setResending(true);
    try {
      const response = await authService.resendOtp({
        email: trimmedEmail,
        purpose: "verify_email",
      });
      setActiveEmail(trimmedEmail);
      sessionStorage.setItem(VERIFY_EMAIL_KEY, trimmedEmail);
      setSearchParams({ email: trimmedEmail }, { replace: true });
      setSuccessMsg(response.message);
      startCooldown();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Could not send verification code right now.");
      }
    } finally {
      setResending(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const trimmedEmail = activeEmail.trim().toLowerCase();
    if (!trimmedEmail) {
      setError("Please enter your email address.");
      return;
    }
    if (!/^\d{6}$/.test(otp)) {
      setError("Please enter the complete 6-digit verification code.");
      return;
    }

    setSubmitting(true);
    const result = await dispatch(
      verifyEmailOtp({ email: trimmedEmail, otp })
    );
    setSubmitting(false);

    if (verifyEmailOtp.fulfilled.match(result)) {
      sessionStorage.removeItem(VERIFY_EMAIL_KEY);
      sessionStorage.removeItem(VERIFY_COOLDOWN_KEY);
      navigate(sanitizeRedirectPath(routeState.from), { replace: true });
      return;
    }

    setError(
      result.payload?.message ?? "Verification failed. Please check the code."
    );
  };

  const handleResend = async (): Promise<void> => {
    setError(null);
    setSuccessMsg(null);

    const trimmedEmail = activeEmail.trim().toLowerCase();
    if (!trimmedEmail) {
      setError("Enter your email address first to resend the code.");
      return;
    }

    setResending(true);
    try {
      const response = await authService.resendOtp({
        email: trimmedEmail,
        purpose: "verify_email",
      });
      setSuccessMsg(response.message);
      setOtp("");
      startCooldown();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Could not resend the verification code right now.");
      }
    } finally {
      setResending(false);
    }
  };

  return (
    <section className="ic-auth-wrap" aria-labelledby="verify-title">
      <div className="ic-card">
        <div className="ic-card-emblem-wrap">
          <div className="ic-card-emblem-box">
            <img
              src={ishaniLogo}
              alt="Ishani Collection monogram"
              className="ic-card-emblem-img"
            />
          </div>
        </div>

        <header className="ic-card-header" style={{ textAlign: "center" }}>
          <p className="ic-eyebrow-ruled">Identity Verification</p>
          <h1 id="verify-title" className="ic-card-title">
            Email Verification
          </h1>
          <p className="ic-card-subtitle">
            {activeEmail
              ? `We sent a 6-digit verification code to ${activeEmail}. It expires in 10 minutes.`
              : "Enter your registered email address to receive a 6-digit verification code."}
          </p>
        </header>

        {!activeEmail ? (
          <form
            className="ic-form"
            onSubmit={(e) => void handleSendInitialOtp(e)}
            noValidate
          >
            {error ? (
              <div className="ic-alert ic-alert-error" role="alert">
                {error}
              </div>
            ) : null}

            <Input
              id="verify-missing-email"
              label="Email address"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="Enter your email address"
              disabled={resending}
              required
            />

            <Button type="submit" variant="primary" fullWidth loading={resending}>
              {resending ? "Sending OTP..." : "Send OTP"}
            </Button>
          </form>
        ) : (
          <form className="ic-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
            {successMsg ? (
              <div className="ic-alert ic-alert-info" role="status">
                {successMsg}
              </div>
            ) : null}

            {error ? (
              <div className="ic-alert ic-alert-error" role="alert">
                {error}
              </div>
            ) : null}

            <Input
              id="verify-email"
              label="Email address"
              type="email"
              value={activeEmail}
              disabled
              readOnly
            />

            <div className="ic-field">
              <span className="ic-label">6-digit verification code</span>
              <OtpInput
                value={otp}
                onChange={setOtp}
                disabled={submitting}
                idPrefix="verify-otp"
              />
              <p className="ic-helper">
                Tip: You can paste all 6 digits directly into the first box.
              </p>
            </div>

            <Button
              type="submit"
              variant="primary"
              fullWidth
              loading={submitting}
              disabled={otp.length !== 6}
            >
              {submitting ? "Verifying..." : "Verify & Continue"}
            </Button>

            <Button
              variant="secondary"
              fullWidth
              disabled={secondsLeft > 0 || resending || submitting}
              onClick={() => void handleResend()}
            >
              {resending
                ? "Sending new code..."
                : secondsLeft > 0
                  ? `Resend code (${secondsLeft}s)`
                  : "Resend code"}
            </Button>
          </form>
        )}

        <footer className="ic-card-footer">
          <Link to="/login" className="ic-link">
            Back to Sign In
          </Link>
        </footer>
      </div>
    </section>
  );
}
