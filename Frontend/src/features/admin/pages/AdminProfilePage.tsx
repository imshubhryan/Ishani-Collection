import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactElement } from "react";
import { useNavigate } from "react-router-dom";
import { useAppDispatch } from "../../../app/hooks";
import { PasswordField } from "../../auth/components/PasswordField";
import { fetchCurrentUser, logoutUser } from "../../auth/state/authSlice";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { ProfileAvatarManager } from "../../shared/components/ProfileAvatarManager";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { adminService } from "../services/admin.service";
import type { AdminAccountProfile } from "../types/admin.types";

const getPasswordStrengthHint = (password: string): { label: string; color: string } => {
  if (!password) {
    return { label: "Minimum 8 characters (max 72).", color: "var(--color-text-muted)" };
  }
  if (password.trim().length === 0 || password.length < 8) {
    return { label: "Too short — use at least 8 characters.", color: "var(--color-error)" };
  }
  let score = 0;
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;

  if (score >= 3) {
    return { label: "Strength: Strong", color: "var(--color-success)" };
  }
  if (score >= 2) {
    return {
      label: "Strength: Fair — add symbols or length for stronger security.",
      color: "var(--color-text-muted)",
    };
  }
  return {
    label: "Strength: Weak — mix uppercase, numbers, and symbols.",
    color: "var(--color-warning)",
  };
};

export function AdminProfilePage(): ReactElement {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [account, setAccount] = useState<AdminAccountProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const loadAccount = useCallback(async (): Promise<void> => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await adminService.getAdminAccount();
      setAccount(res.account);
      setName(res.account.name);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Failed to load admin profile.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAccount();
  }, [loadAccount]);

  const strength = useMemo(() => getPasswordStrengthHint(newPassword), [newPassword]);
  const isProfileDirty = account ? name.trim() !== account.name.trim() : false;

  const handleCancelPassword = (): void => {
    setPasswordOpen(false);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPasswordError(null);
    setPasswordSuccess(null);
  };

  const handleSaveName = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (!isProfileDirty || savingProfile) {
      return;
    }
    setProfileError(null);
    setProfileSuccess(null);

    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 60) {
      setProfileError("Name must be between 2 and 60 characters.");
      return;
    }

    setSavingProfile(true);
    try {
      const res = await adminService.updateAdminAccountName(trimmed);
      setAccount(res.account);
      setName(res.account.name);
      await dispatch(fetchCurrentUser());
      setProfileSuccess("Profile name updated.");
      showToast("Profile updated.", "success");
    } catch (err) {
      setProfileError(err instanceof ApiError ? err.message : "Failed to update profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError("Please enter your current password.");
      return;
    }
    if (newPassword.trim().length === 0 || newPassword.length < 8 || newPassword.length > 72) {
      setPasswordError("New password must be 8–72 characters and not all whitespace.");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("New password must be different from your current password.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New password and confirmation do not match.");
      return;
    }

    setSavingPassword(true);
    try {
      const res = await adminService.changeAdminPassword({
        currentPassword,
        newPassword,
      });
      setPasswordSuccess(res.message);
      showToast("Password changed. Please log in again.", "success");
      await dispatch(logoutUser());
      navigate("/login", {
        replace: true,
        state: {
          from: "/admin",
          notice: "Your password was changed. Please log in again.",
        },
      });
    } catch (err) {
      setPasswordError(err instanceof ApiError ? err.message : "Failed to change password.");
    } finally {
      setSavingPassword(false);
    }
  };

  if (loading) {
    return <Skeleton variant="profile" />;
  }

  if (loadError || !account) {
    return (
      <ErrorState
        title="Could not load admin profile"
        message={loadError ?? "Admin account not found."}
        onRetry={() => void loadAccount()}
      />
    );
  }

  return (
    <section aria-label="Account profile and security" className="ic-admin-stack" style={{ maxWidth: "760px" }}>
      <form onSubmit={(e) => void handleSaveName(e)} className="ic-card ic-admin-stack">
        <ProfileAvatarManager
          avatarUrl={account.avatarUrl}
          userName={account.name}
          onUpload={async (file, onProgress) => {
            const res = await adminService.uploadAdminAvatar(file, onProgress);
            setAccount(res.account);
            await dispatch(fetchCurrentUser());
          }}
          onRemove={async () => {
            const res = await adminService.removeAdminAvatar();
            setAccount(res.account);
            await dispatch(fetchCurrentUser());
          }}
        />

        <div className="ic-admin-readonly-grid" aria-label="Account attributes">
          <div className="ic-admin-readonly-item">
            <span className="ic-admin-readonly-label">Email Address</span>
            <span className="ic-admin-readonly-value">{account.email}</span>
          </div>
          <div className="ic-admin-readonly-item">
            <span className="ic-admin-readonly-label">Role</span>
            <div>
              <Badge variant="primary">{account.role.toUpperCase()}</Badge>
            </div>
          </div>
        </div>

        <Input
          id="admin-profile-name"
          label="Full Name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setProfileError(null);
            setProfileSuccess(null);
          }}
          minLength={2}
          maxLength={60}
          required
        />

        {profileError && (
          <p className="ic-helper" style={{ color: "var(--color-error)" }} role="alert">
            {profileError}
          </p>
        )}
        {profileSuccess && (
          <p className="ic-helper" style={{ color: "var(--color-success)" }} role="status">
            {profileSuccess}
          </p>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--space-2)" }}>
          {isProfileDirty ? (
            <Button
              type="button"
              variant="secondary"
              disabled={savingProfile}
              onClick={() => {
                setName(account.name);
                setProfileError(null);
                setProfileSuccess(null);
              }}
            >
              Cancel
            </Button>
          ) : null}
          <Button
            type="submit"
            variant="primary"
            disabled={!isProfileDirty || savingProfile}
            loading={savingProfile}
          >
            {savingProfile ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </form>

      <div className="ic-card ic-admin-stack">
        <div className="ic-row-between" style={{ alignItems: "flex-start", gap: "var(--space-3)" }}>
          <div>
            <h2 className="ic-card-title">Password &amp; Security</h2>
            <p className="ic-card-subtitle">
              Update your account password. Changing your password signs out all active sessions.
            </p>
          </div>
          {!passwordOpen ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setPasswordOpen(true)}
            >
              Change Password
            </Button>
          ) : null}
        </div>

        {passwordOpen ? (
          <form onSubmit={(e) => void handleChangePassword(e)} className="ic-admin-stack" style={{ paddingTop: "var(--space-2)", borderTop: "1px solid var(--color-border)" }}>
            <PasswordField
              id="admin-current-password"
              label="Current Password"
              value={currentPassword}
              onChange={setCurrentPassword}
              autoComplete="current-password"
              required
            />

            <div>
              <PasswordField
                id="admin-new-password"
                label="New Password"
                value={newPassword}
                onChange={setNewPassword}
                autoComplete="new-password"
                required
              />
              <p className="ic-helper" style={{ color: strength.color, marginTop: "4px" }}>
                {strength.label}
              </p>
            </div>

            <PasswordField
              id="admin-confirm-password"
              label="Confirm New Password"
              value={confirmPassword}
              onChange={setConfirmPassword}
              autoComplete="new-password"
              required
            />

            {confirmPassword && newPassword !== confirmPassword ? (
              <p className="ic-helper" style={{ color: "var(--color-error)" }}>
                Passwords do not match.
              </p>
            ) : null}

            {passwordError && (
              <p className="ic-helper" style={{ color: "var(--color-error)" }} role="alert">
                {passwordError}
              </p>
            )}
            {passwordSuccess && (
              <p className="ic-helper" style={{ color: "var(--color-success)" }} role="status">
                {passwordSuccess}
              </p>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--space-2)" }}>
              <Button
                type="button"
                variant="secondary"
                disabled={savingPassword}
                onClick={handleCancelPassword}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={savingPassword}>
                {savingPassword ? "Saving..." : "Save Password"}
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    </section>
  );
}
