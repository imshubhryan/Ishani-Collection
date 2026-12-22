import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAppDispatch } from "../../../app/hooks";
import { GoogleSignInButton } from "../../auth/components/GoogleSignInButton";
import { PasswordField } from "../../auth/components/PasswordField";
import { fetchCurrentUser, logoutUser } from "../../auth/state/authSlice";
import type { User } from "../../auth/types/auth.types";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import { ErrorState } from "../../shared/components/ErrorState";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { accountService } from "../services/account.service";
import type { CustomerSession } from "../types/account.types";

export function SecuritySection({ user }: { user: User }): ReactElement {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  const [sessions, setSessions] = useState<CustomerSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<CustomerSession | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [loggingOutCurrent, setLoggingOutCurrent] = useState(false);
  const [loggingOutAll, setLoggingOutAll] = useState(false);

  const loadSessions = useCallback(async (): Promise<void> => {
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const res = await accountService.listSessions();
      setSessions(res.items);
    } catch (err) {
      setSessionsError(err instanceof ApiError ? err.message : "Could not load sessions.");
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const handleChangePassword = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setPwError(null);

    if (!currentPassword) {
      setPwError("Please enter your current password.");
      return;
    }
    if (newPassword.trim().length === 0 || newPassword.length < 8 || newPassword.length > 72) {
      setPwError("New password must be 8–72 characters and not only whitespace.");
      return;
    }
    if (newPassword === currentPassword) {
      setPwError("New password must differ from your current password.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError("New password and confirmation do not match.");
      return;
    }

    setPwSaving(true);
    try {
      await accountService.changePassword({ currentPassword, newPassword });
      showToast("Password updated. Please log in again.", "success");
      await dispatch(logoutUser());
      navigate("/login", {
        replace: true,
        state: { notice: "Your password was changed. Please log in again." },
      });
    } catch (err) {
      setPwError(err instanceof ApiError ? err.message : "Could not update password.");
    } finally {
      setPwSaving(false);
    }
  };

  const handleRevokeSession = async (): Promise<void> => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      await accountService.revokeSession(revokeTarget.id);
      setSessions((prev) => prev.filter((s) => s.id !== revokeTarget.id));
      showToast("Session revoked.", "success");
      setRevokeTarget(null);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not revoke session.", "error");
    } finally {
      setRevoking(false);
    }
  };

  const handleLogoutCurrent = async (): Promise<void> => {
    if (loggingOutCurrent) return;
    setLoggingOutCurrent(true);
    try {
      await dispatch(logoutUser());
      navigate("/login", { state: { notice: "You have signed out from this device." } });
    } finally {
      setLoggingOutCurrent(false);
    }
  };

  const handleLogoutAll = async (): Promise<void> => {
    setLoggingOutAll(true);
    try {
      await accountService.logoutAll();
      await dispatch(logoutUser());
      navigate("/login", {
        state: { notice: "Signed out from all active devices." },
      });
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not sign out.", "error");
    } finally {
      setLoggingOutAll(false);
    }
  };

  return (
    <div className="ic-admin-stack">
      <div className="ic-card">
        <header className="ic-card-header">
          <p className="ic-eyebrow">Credentials</p>
          <h2 className="ic-card-title">Change Password</h2>
          <p className="ic-card-subtitle">
            Changing your password logs out all devices and sends a security notification email.
          </p>
        </header>

        {user.hasPassword ? (
          <form className="ic-form" onSubmit={(e) => void handleChangePassword(e)} noValidate>
            {pwError ? (
              <div className="ic-alert ic-alert-error" role="alert">
                {pwError}
              </div>
            ) : null}

            <PasswordField
              id="sec-current-pw"
              label="Current Password"
              value={currentPassword}
              onChange={setCurrentPassword}
              autoComplete="current-password"
              disabled={pwSaving}
            />

            <PasswordField
              id="sec-new-pw"
              label="New Password"
              value={newPassword}
              onChange={setNewPassword}
              autoComplete="new-password"
              helperText="8 to 72 characters; must differ from your current password."
              disabled={pwSaving}
            />

            <PasswordField
              id="sec-confirm-pw"
              label="Confirm New Password"
              value={confirmPassword}
              onChange={setConfirmPassword}
              autoComplete="new-password"
              disabled={pwSaving}
            />

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <Button type="submit" variant="primary" loading={pwSaving}>
                {pwSaving ? "Updating..." : "Update Password"}
              </Button>
            </div>
          </form>
        ) : (
          <div className="ic-alert ic-alert-info">
            You signed in with Google and have not set a password yet.{" "}
            <Link to="/forgot-password" className="ic-link">
              Set a password via Forgot Password
            </Link>
            .
          </div>
        )}
      </div>

      <div className="ic-card ic-admin-stack">
        <div className="ic-row-between" style={{ flexWrap: "wrap", gap: "var(--space-2)" }}>
          <div>
            <p className="ic-eyebrow">Active Logins</p>
            <h2 className="ic-card-title">Sessions &amp; Devices</h2>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)" }}>
            <Button
              variant="secondary"
              size="sm"
              loading={loggingOutCurrent}
              onClick={() => void handleLogoutCurrent()}
            >
              {loggingOutCurrent ? "Signing out..." : "Logout This Device"}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={loggingOutAll}
              onClick={() => void handleLogoutAll()}
            >
              {loggingOutAll ? "Signing out..." : "Logout All Devices"}
            </Button>
          </div>
        </div>

        {sessionsLoading ? (
          <Skeleton variant="line" count={3} />
        ) : sessionsError ? (
          <ErrorState
            title="Could not load active sessions"
            message={sessionsError}
            onRetry={() => void loadSessions()}
          />
        ) : sessions.length === 0 ? (
          <p className="ic-card-subtitle">No active refresh-token sessions found.</p>
        ) : (
          <div className="ic-admin-table-wrap">
            <table className="ic-admin-table">
              <thead>
                <tr>
                  <th>Device</th>
                  <th>IP</th>
                  <th>Last Used</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td data-label="Device">
                      <strong>{s.device}</strong>{" "}
                      {s.isCurrent ? <Badge variant="primary">Current</Badge> : null}
                    </td>
                    <td data-label="IP">{s.ip}</td>
                    <td data-label="Last Used">
                      {new Date(s.lastUsedAt).toLocaleString("en-IN")}
                    </td>
                    <td data-label="Action">
                      <Button
                        variant="text"
                        size="sm"
                        onClick={() => setRevokeTarget(s)}
                      >
                        Revoke
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Revoke session?"
        description={
          revokeTarget
            ? `Sign out "${revokeTarget.device}" (${revokeTarget.ip})?`
            : undefined
        }
        confirmLabel={revoking ? "Revoking..." : "Revoke Session"}
        confirmDisabled={revoking}
        confirmLoading={revoking}
        onConfirm={() => void handleRevokeSession()}
        onClose={() => setRevokeTarget(null)}
      />
    </div>
  );
}

export function PreferencesSection({ user }: { user: User }): ReactElement {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [offerEmails, setOfferEmails] = useState(
    Boolean(user.notificationPreferences?.offerEmails)
  );
  const [savingPrefs, setSavingPrefs] = useState(false);

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleSavePrefs = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      await accountService.updatePreferences(offerEmails);
      await dispatch(fetchCurrentUser());
      showToast("Notification preferences saved.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not save preferences.", "error");
    } finally {
      setSavingPrefs(false);
    }
  };

  const executeDeleteAccount = async (payload: {
    password?: string;
    googleIdToken?: string;
  }): Promise<void> => {
    setDeleteError(null);
    setDeleting(true);
    try {
      await accountService.deleteAccount(payload);
      await dispatch(logoutUser());
      showToast("Your account has been deleted.", "success");
      navigate("/", { replace: true });
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : "Could not delete account.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="ic-admin-stack">
      <form onSubmit={(e) => void handleSavePrefs(e)} className="ic-card ic-admin-stack">
        <div>
          <p className="ic-eyebrow">Communications</p>
          <h2 className="ic-card-title">Notification Preferences</h2>
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: "var(--space-2)", fontSize: "var(--text-sm)" }}>
          <input type="checkbox" checked disabled />
          Order &amp; delivery updates (required for transactional receipts)
        </label>

        <label style={{ display: "flex", alignItems: "center", gap: "var(--space-2)", fontSize: "var(--text-sm)" }}>
          <input
            type="checkbox"
            checked={offerEmails}
            onChange={(e) => setOfferEmails(e.target.checked)}
          />
          New weave launches, festive edits &amp; private offers
        </label>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button type="submit" variant="primary" loading={savingPrefs}>
            {savingPrefs ? "Saving..." : "Save Preferences"}
          </Button>
        </div>
      </form>

      <div className="ic-card ic-admin-stack" style={{ borderColor: "var(--color-error)" }}>
        <div>
          <p className="ic-eyebrow" style={{ color: "var(--color-error)" }}>
            Account Removal
          </p>
          <h2 className="ic-card-title">Delete Account</h2>
          <p className="ic-card-subtitle">
            Deactivates your profile, removes saved addresses and wishlist, revokes all sessions,
            and anonymises your personal details. Past order records are retained for tax compliance.
          </p>
        </div>
        <div>
          <Button variant="secondary" onClick={() => setDeleteModalOpen(true)}>
            Request Account Deletion
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={deleteModalOpen}
        title="Delete your account?"
        description="This action cannot be undone. Your personal details will be anonymised and all sessions closed."
        confirmLabel={deleting ? "Deleting..." : "Confirm Delete Account"}
        confirmDisabled={deleting || (!user.hasPassword)}
        confirmLoading={deleting}
        hideConfirm={!user.hasPassword}
        onConfirm={() => void executeDeleteAccount({ password: deletePassword })}
        onClose={() => {
          setDeleteModalOpen(false);
          setDeletePassword("");
          setDeleteError(null);
        }}
      >
        <div className="ic-admin-stack" style={{ gap: "var(--space-3)" }}>
          {deleteError ? (
            <div className="ic-alert ic-alert-error" role="alert">
              {deleteError}
            </div>
          ) : null}

          {user.hasPassword ? (
            <PasswordField
              id="delete-account-password"
              label="Enter Password to Confirm"
              value={deletePassword}
              onChange={setDeletePassword}
              autoComplete="current-password"
              disabled={deleting}
            />
          ) : (
            <div className="ic-admin-stack" style={{ gap: "var(--space-2)" }}>
              <p className="ic-helper">
                Re-authenticate with Google to confirm deletion of your Google-linked account:
              </p>
              <GoogleSignInButton
                onCredential={(idToken) => void executeDeleteAccount({ googleIdToken: idToken })}
                disabled={deleting}
              />
            </div>
          )}
        </div>
      </ConfirmDialog>
    </div>
  );
}

const HELP_LINKS = [
  { label: "Frequently Asked Questions (FAQs)", to: "/faqs" },
  { label: "Contact Support", to: "/contact" },
  { label: "About Ishani Collection", to: "/pages/about" },
  { label: "Shipping Policy", to: "/pages/shipping-policy" },
  { label: "Return & Exchange Policy", to: "/pages/return-exchange-policy" },
  { label: "Refund Policy", to: "/pages/refund-policy" },
  { label: "Privacy Policy", to: "/pages/privacy-policy" },
  { label: "Terms & Conditions", to: "/pages/terms" },
] as const;

export function HelpSection(): ReactElement {
  return (
    <div className="ic-card ic-admin-stack">
      <div>
        <p className="ic-eyebrow">Support &amp; Policies</p>
        <h2 className="ic-card-title">Help &amp; Store Policies</h2>
        <p className="ic-card-subtitle">
          Quick links to FAQs, contact details, and storefront policies (placeholder routes until public policy pages are published).
        </p>
      </div>

      <ul className="ic-meta-list">
        {HELP_LINKS.map((item) => (
          <li key={item.to} className="ic-meta-item">
            <Link to={item.to} className="ic-link">
              {item.label}
            </Link>
            <span className="ic-helper">{item.to}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
