import { useState, type FormEvent, type ReactElement } from "react";
import { Link, useNavigate } from "react-router-dom";
import ishaniLogo from "../../../assets/ishani-logo.png";
import { ApiError } from "../../shared/api/apiClient";
import { Button } from "../../shared/components/Button";
import { Input } from "../../shared/components/Input";
import { authService } from "../services/auth.service";

export function ForgotPasswordPage(): ReactElement {
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(null);
    setSentMessage(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setError("Please enter your email address.");
      return;
    }

    setLoading(true);
    try {
      const response = await authService.forgotPassword({
        email: normalizedEmail,
      });
      setSentMessage(response.message);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Unable to process your request right now.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="ic-auth-wrap" aria-labelledby="forgot-title">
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
          <p className="ic-eyebrow-ruled">Password Recovery</p>
          <h1 id="forgot-title" className="ic-card-title">
            Reset your password
          </h1>
          <p className="ic-card-subtitle">
            Enter your account email and we will send a 6-digit reset code valid
            for 10 minutes.
          </p>
        </header>

        <form className="ic-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
          {error ? (
            <div className="ic-alert ic-alert-error" role="alert">
              {error}
            </div>
          ) : null}

          {sentMessage ? (
            <div className="ic-alert ic-alert-success" role="status">
              {sentMessage}
            </div>
          ) : null}

          <Input
            id="forgot-email"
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

          <Button type="submit" variant="primary" fullWidth loading={loading}>
            {loading ? "Sending reset code..." : "Send Reset Code"}
          </Button>

          {sentMessage ? (
            <Button
              variant="secondary"
              fullWidth
              onClick={() =>
                navigate("/reset-password", {
                  state: {
                    email: email.trim().toLowerCase(),
                    justSent: true,
                  },
                })
              }
            >
              Continue to Enter Reset Code
            </Button>
          ) : null}
        </form>

        <footer className="ic-card-footer">
          <Link to="/reset-password" className="ic-link">
            Already have a reset code?
          </Link>
          <Link to="/login" className="ic-link">
            Back to Sign In
          </Link>
        </footer>
      </div>
    </section>
  );
}
