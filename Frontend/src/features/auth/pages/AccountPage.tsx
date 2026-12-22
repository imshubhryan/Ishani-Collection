import { useState, type FormEvent, type ReactElement } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAppDispatch, useAppSelector } from "../../../app/hooks";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { Input } from "../../shared/components/Input";
import { useStorefrontUi } from "../../shared/state/storefrontContext";
import { PasswordField } from "../components/PasswordField";
import { authService } from "../services/auth.service";
import {
  logoutAllDevices,
  updateUserProfile,
} from "../state/authSlice";

const getInitials = (fullName: string): string => {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "IC";
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
};

export function AccountPage(): ReactElement {
  const { user } = useAppSelector((state) => state.auth);
  const { wishlistIds, cartItems } = useStorefrontUi();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();

  const [name, setName] = useState(user?.name ?? "");
  const [nameSaving, setNameSaving] = useState(false);
  const [nameSuccess, setNameSuccess] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);

  const [loggingOutAll, setLoggingOutAll] = useState(false);
  const [logoutAllError, setLogoutAllError] = useState<string | null>(null);

  if (!user) {
    return <></>;
  }

  const handleProfileSave = async (
    event: FormEvent<HTMLFormElement>
  ): Promise<void> => {
    event.preventDefault();
    setNameSuccess(null);
    setNameError(null);

    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 80) {
      setNameError("Name must be between 2 and 80 characters.");
      return;
    }

    setNameSaving(true);
    const result = await dispatch(updateUserProfile({ name: trimmed }));
    setNameSaving(false);

    if (updateUserProfile.fulfilled.match(result)) {
      setNameSuccess("Profile details saved.");
      return;
    }

    setNameError(result.payload?.message ?? "Could not update profile.");
  };

  const handlePasswordChange = async (
    event: FormEvent<HTMLFormElement>
  ): Promise<void> => {
    event.preventDefault();
    setPwSuccess(null);
    setPwError(null);

    if (!currentPassword) {
      setPwError("Please enter your current password.");
      return;
    }
    if (
      newPassword.trim().length === 0 ||
      newPassword.length < 8 ||
      newPassword.length > 72
    ) {
      setPwError("New password must be 8 to 72 characters and not only whitespace.");
      return;
    }

    setPwSaving(true);
    try {
      const response = await authService.changePassword({
        currentPassword,
        newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setPwSuccess(response.message);
    } catch (err) {
      if (err instanceof ApiError) {
        setPwError(err.message);
      } else {
        setPwError("Unable to change password right now.");
      }
    } finally {
      setPwSaving(false);
    }
  };

  const handleLogoutAll = async (): Promise<void> => {
    setLoggingOutAll(true);
    setLogoutAllError(null);
    try {
      const result = await dispatch(logoutAllDevices());
      if (logoutAllDevices.fulfilled.match(result)) {
        navigate("/login", {
          state: { notice: "Signed out from all active sessions." },
        });
      } else {
        setLogoutAllError(
          result.payload?.message ?? "Unable to sign out from all active sessions."
        );
      }
    } finally {
      setLoggingOutAll(false);
    }
  };

  return (
    <section aria-labelledby="account-dashboard-title">
      <div className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Member Account</p>
          <h1 id="account-dashboard-title" className="ic-page-title">
            Account Dashboard
          </h1>
          <p className="ic-card-subtitle">
            Manage your personal profile, security credentials, and active sessions.
          </p>
        </div>
        <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
          <Button variant="secondary" size="sm" to="/wishlist">
            Wishlist ({wishlistIds.length})
          </Button>
          <Button variant="secondary" size="sm" to="/cart">
            Shopping Bag ({cartItems.length})
          </Button>
        </div>
      </div>

      <div className="ic-account-grid">
        <aside className="ic-card">
          <div className="ic-avatar-row">
            <div className="ic-avatar-initials" aria-hidden="true">
              {getInitials(user.name)}
            </div>
            <Badge variant={user.emailVerified ? "primary" : "warning"}>
              {user.emailVerified ? "Verified" : "Unverified"}
            </Badge>
          </div>

          <h2 className="ic-card-title">{user.name}</h2>
          <p className="ic-card-subtitle">{user.email}</p>

          <ul className="ic-meta-list">
            <li className="ic-meta-item">
              <span className="ic-meta-label">Membership Role</span>
              <Badge variant="neutral">{user.role}</Badge>
            </li>
            <li className="ic-meta-item">
              <span className="ic-meta-label">Password Sign-In</span>
              <span>{user.hasPassword ? "Enabled" : "Google Only"}</span>
            </li>
          </ul>

          {logoutAllError ? (
            <div className="ic-alert ic-alert-error" role="alert">
              {logoutAllError}
            </div>
          ) : null}

          <Button
            variant="secondary"
            fullWidth
            disabled={loggingOutAll}
            onClick={() => void handleLogoutAll()}
          >
            {loggingOutAll ? "Signing out..." : "Logout All Devices"}
          </Button>
        </aside>

        <div className="ic-account-stack">
          <div className="ic-card">
            <header className="ic-card-header">
              <p className="ic-eyebrow">Identity</p>
              <h2 className="ic-card-title">Profile details</h2>
            </header>

            <form
              className="ic-form"
              onSubmit={(e) => void handleProfileSave(e)}
              noValidate
            >
              {nameSuccess ? (
                <div className="ic-alert ic-alert-success" role="status">
                  {nameSuccess}
                </div>
              ) : null}
              {nameError ? (
                <div className="ic-alert ic-alert-error" role="alert">
                  {nameError}
                </div>
              ) : null}

              <Input
                id="account-name"
                label="Full Name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={nameSaving}
                required
              />

              <Input
                id="account-email"
                label="Email Address"
                type="email"
                value={user.email}
                disabled
                readOnly
              />

              <div className="ic-row-between">
                <span />
                <Button type="submit" variant="primary" disabled={nameSaving}>
                  {nameSaving ? "Saving..." : "Save"}
                </Button>
              </div>
            </form>
          </div>

          <div className="ic-card">
            <header className="ic-card-header">
              <p className="ic-eyebrow">Credentials</p>
              <h2 className="ic-card-title">Security &amp; password</h2>
              <p className="ic-card-subtitle">
                Updating your password revokes all existing sessions across other devices.
              </p>
            </header>

            {user.hasPassword ? (
              <form
                className="ic-form"
                onSubmit={(e) => void handlePasswordChange(e)}
                noValidate
              >
                {pwSuccess ? (
                  <div className="ic-alert ic-alert-success" role="status">
                    {pwSuccess}
                  </div>
                ) : null}
                {pwError ? (
                  <div className="ic-alert ic-alert-error" role="alert">
                    {pwError}
                  </div>
                ) : null}

                <PasswordField
                  id="account-current-password"
                  label="Current Password"
                  value={currentPassword}
                  onChange={setCurrentPassword}
                  autoComplete="current-password"
                  disabled={pwSaving}
                />

                <PasswordField
                  id="account-new-password"
                  label="New Password"
                  value={newPassword}
                  onChange={setNewPassword}
                  autoComplete="new-password"
                  helperText="Use 8 to 72 characters. Avoid spaces-only passwords."
                  disabled={pwSaving}
                />

                <div className="ic-row-between">
                  <span />
                  <Button type="submit" variant="primary" disabled={pwSaving}>
                    {pwSaving ? "Updating..." : "Update Password"}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="ic-alert ic-alert-info">
                You signed in using Google and have not created a password yet.{" "}
                <Link to="/forgot-password" className="ic-link">
                  Set a password via email verification
                </Link>
                .
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
