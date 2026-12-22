import { useState, type FormEvent, type ReactElement } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import ishaniLogo from "../../../assets/ishani-logo.png";
import { ApiError } from "../../shared/api/apiClient";
import { Button } from "../../shared/components/Button";
import { Input } from "../../shared/components/Input";
import { OtpInput } from "../components/OtpInput";
import { PasswordField } from "../components/PasswordField";
import { useCountdown } from "../hooks/useCountdown";
import { authService } from "../services/auth.service";

interface ResetLocationState {
  email?: string;
  justSent?: boolean;
}

export function ResetPasswordPage(): ReactElement {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const routeState = (location.state as ResetLocationState | null) ?? {};
  const initialEmail =
    routeState.email ?? searchParams.get("email") ?? "";

  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const { secondsLeft, restart } = useCountdown(routeState.justSent ? 60 : 0);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(null);
    setInfoMessage(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setError("Please enter your email address.");
      return;
    }
    if (!/^\d{6}$/.test(otp)) {
      setError("Please enter the 6-digit code from your email.");
      return;
    }
    if (
      newPassword.trim().length === 0 ||
      newPassword.length < 8 ||
      newPassword.length > 72
    ) {
      setError("New password must be 8 to 72 characters and not only whitespace.");
      return;
    }

    setSubmitting(true);
    try {
      await authService.resetPassword({
        email: normalizedEmail,
        otp,
        newPassword,
      });
      navigate("/login", {
        replace: true,
        state: {
          notice:
            "Your password has been reset. Please sign in with your new password.",
        },
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Could not reset password right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async (): Promise<void> => {
    setError(null);
    setInfoMessage(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setError("Enter your email address first to request another code.");
      return;
    }

    setResending(true);
    try {
      const response = await authService.resendOtp({
        email: normalizedEmail,
        purpose: "reset_password",
      });
      setInfoMessage(response.message);
      setOtp("");
      restart(60);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Could not resend the reset code right now.");
      }
    } finally {
      setResending(false);
    }
  };

  return (
    <section className="ic-auth-wrap" aria-labelledby="reset-title">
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
          <p className="ic-eyebrow-ruled">Set New Password</p>
          <h1 id="reset-title" className="ic-card-title">
            Complete password reset
          </h1>
          <p className="ic-card-subtitle">
            Enter the 6-digit code sent to your email and choose a new password.
            All existing sessions will be signed out.
          </p>
        </header>

        <form className="ic-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
          {infoMessage ? (
            <div className="ic-alert ic-alert-info" role="status">
              {infoMessage}
            </div>
          ) : null}

          {error ? (
            <div className="ic-alert ic-alert-error" role="alert">
              {error}
            </div>
          ) : null}

          <Input
            id="reset-email"
            label="Email address"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Enter your email address"
            disabled={submitting || resending}
            required
          />

          <div className="ic-field">
            <span className="ic-label">6-digit reset code</span>
            <OtpInput
              value={otp}
              onChange={setOtp}
              disabled={submitting}
              idPrefix="reset-otp"
            />
          </div>

          <PasswordField
            id="reset-new-password"
            label="New password"
            value={newPassword}
            onChange={setNewPassword}
            autoComplete="new-password"
            placeholder="Create a new password"
            helperText="Use 8 to 72 characters. Avoid spaces-only passwords."
            disabled={submitting}
          />

          <Button type="submit" variant="primary" fullWidth loading={submitting}>
            {submitting ? "Updating password..." : "Reset Password"}
          </Button>

          <Button
            variant="secondary"
            fullWidth
            disabled={secondsLeft > 0 || resending || submitting}
            onClick={() => void handleResend()}
          >
            {resending
              ? "Sending code..."
              : secondsLeft > 0
                ? `Resend code (${secondsLeft}s)`
                : "Resend reset code"}
          </Button>
        </form>

        <footer className="ic-card-footer">
          <Link to="/login" className="ic-link">
            Back to Sign In
          </Link>
        </footer>
      </div>
    </section>
  );
}
