import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useAppDispatch, useAppSelector } from "../../../app/hooks";
import { fetchCurrentUser } from "../../auth/state/authSlice";
import { ApiError } from "../../shared/api/apiClient";
import { AppIcon } from "../../shared/components/AppIcon";
import { Avatar } from "../../shared/components/Avatar";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { Input } from "../../shared/components/Input";
import { ProfileAvatarManager } from "../../shared/components/ProfileAvatarManager";
import { useToast } from "../../shared/state/toastContext";
import { AddressesSection } from "../components/AddressesSection";
import {
  HelpSection,
  PreferencesSection,
  SecuritySection,
} from "../components/SecurityAndPrefsSections";
import { accountService } from "../services/account.service";

type AccountTab =
  | "profile"
  | "addresses"
  | "security"
  | "preferences"
  | "help";

const ACCOUNT_TABS: ReadonlyArray<{ id: AccountTab; label: string; icon: string }> = [
  { id: "profile", label: "Profile", icon: "user-3" },
  { id: "addresses", label: "Addresses", icon: "map-pin-2" },
  { id: "security", label: "Security", icon: "shield-keyhole" },
  { id: "preferences", label: "Preferences", icon: "notification-3" },
  { id: "help", label: "Help", icon: "question" },
];

const normalizePhone = (raw: string): string => {
  const digits = raw.replace(/[\s\-()+]/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
};

export function AccountHubPage(): ReactElement {
  const [searchParams] = useSearchParams();
  const { user } = useAppSelector((state) => state.auth);
  const dispatch = useAppDispatch();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<AccountTab>("profile");
  const [name, setName] = useState(user?.name ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [navProgress, setNavProgress] = useState(0.45);
  const navRef = useRef<HTMLElement | null>(null);

  const updateNavProgress = useCallback((): void => {
    const el = navRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 0) {
      setNavProgress(1);
      return;
    }
    const baseRatio = Math.min(1, el.clientWidth / el.scrollWidth);
    const ratio = el.scrollLeft / maxScroll;
    setNavProgress(Math.min(1, Math.max(baseRatio, baseRatio + ratio * (1 - baseRatio))));
  }, []);

  useEffect(() => {
    updateNavProgress();
    window.addEventListener("resize", updateNavProgress, { passive: true });
    return () => {
      window.removeEventListener("resize", updateNavProgress);
    };
  }, [updateNavProgress]);

  useEffect(() => {
    void dispatch(fetchCurrentUser());
  }, [dispatch]);

  useEffect(() => {
    if (user) {
      setName(user.name);
      setPhone(user.phone ?? "");
    }
  }, [user]);

  const requestedTab = searchParams.get("tab");
  const requestedOrderId = searchParams.get("orderId")?.trim();
  if (requestedTab === "orders") {
    return (
      <Navigate
        to={requestedOrderId ? `/account/orders/${requestedOrderId}` : "/account/orders"}
        replace
      />
    );
  }

  if (!user) {
    return <></>;
  }

  const handleSaveProfile = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setSaveError(null);
    setSaveSuccess(null);

    const trimmedName = name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 60) {
      setSaveError("Name must be between 2 and 60 characters.");
      return;
    }

    const trimmedPhone = phone.trim();
    const normalizedPhone = trimmedPhone ? normalizePhone(trimmedPhone) : null;
    if (normalizedPhone !== null && !/^[6-9]\d{9}$/.test(normalizedPhone)) {
      setSaveError("Enter a valid 10-digit Indian mobile number.");
      return;
    }

    setSaving(true);
    try {
      await accountService.updateProfile({
        name: trimmedName,
        phone: normalizedPhone,
      });
      await dispatch(fetchCurrentUser());
      setSaveSuccess("Profile updated.");
      showToast("Profile updated.", "success");
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : "Could not update profile.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-labelledby="account-hub-title" className="ic-account-shell">
      <header className="ic-account-header">
        <div className="ic-account-identity">
          <Avatar src={user.avatarUrl} alt={user.name} size="lg" />
          <div className="ic-account-identity-text">
            <h1 id="account-hub-title" className="ic-account-title">
              My Profile
            </h1>
            <p className="ic-account-subtitle">
              Manage your personal details, saved addresses, security, and preferences.
            </p>
          </div>
        </div>
        <div className="ic-account-badges">
          <Badge variant={user.emailVerified ? "success" : "warning"}>
            {user.emailVerified ? "Email Verified" : "Unverified"}
          </Badge>
          <Badge variant={user.googleLinked ? "primary" : "neutral"}>
            {user.googleLinked ? "Google Linked" : "Google Not Linked"}
          </Badge>
        </div>
      </header>

      <div className="ic-account-layout">
        <div className="ic-account-nav-wrap">
          <nav
            ref={navRef}
            role="tablist"
            aria-label="Account sections"
            className="ic-account-nav"
            onScroll={updateNavProgress}
          >
            {ACCOUNT_TABS.map((tab) => {
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`ic-account-nav-item ${isSelected ? "is-active" : ""}`}
                  onClick={(e) => {
                    setActiveTab(tab.id);
                    const reduced =
                      typeof window !== "undefined" &&
                      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
                    e.currentTarget.scrollIntoView({
                      behavior: reduced ? "auto" : "smooth",
                      inline: "nearest",
                      block: "nearest",
                    });
                  }}
                >
                  <AppIcon
                    name={isSelected ? `${tab.icon}-fill` : `${tab.icon}-line`}
                    size={18}
                  />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="ic-account-nav-progress" aria-hidden="true">
            <span
              className="ic-account-nav-progress-bar"
              style={{ transform: `scaleX(${navProgress})` }}
            />
          </div>

          <div className="ic-account-nav-hint" aria-hidden="true">
            <span>Swipe to see all sections</span>
            <span className="ic-account-nav-hint-arrow">&rarr;</span>
          </div>
        </div>

        <div className="ic-account-main">
          {activeTab === "profile" ? (
            <div className="ic-account-profile-card">
              <div className="ic-account-section-head">
                <p className="ic-eyebrow">Identity</p>
                <h2 className="ic-account-section-title">Profile Details</h2>
              </div>

              <ProfileAvatarManager
                avatarUrl={user.avatarUrl}
                userName={user.name}
                onUpload={async (file, onProgress) => {
                  await accountService.uploadAvatar(file, onProgress);
                  await dispatch(fetchCurrentUser());
                }}
                onRemove={async () => {
                  await accountService.removeAvatar();
                  await dispatch(fetchCurrentUser());
                }}
              />

              <form onSubmit={(e) => void handleSaveProfile(e)} className="ic-form ic-account-form" noValidate>
                {saveSuccess ? (
                  <div className="ic-alert ic-alert-success" role="status">
                    {saveSuccess}
                  </div>
                ) : null}
                {saveError ? (
                  <div className="ic-alert ic-alert-error" role="alert">
                    {saveError}
                  </div>
                ) : null}

                <div className="ic-account-form-grid">
                  <Input
                    id="hub-name"
                    label="Full Name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter your full name"
                    minLength={2}
                    maxLength={60}
                    disabled={saving}
                    required
                  />
                  <Input
                    id="hub-phone"
                    label="Mobile Number (10 digits)"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Enter your 10-digit mobile number"
                    disabled={saving}
                  />
                </div>

                <Input
                  id="hub-email"
                  label="Email Address (cannot be changed)"
                  type="email"
                  value={user.email}
                  disabled
                  readOnly
                />

                <ul className="ic-meta-list ic-account-meta">
                  <li className="ic-meta-item">
                    <span className="ic-meta-label">Google Sign-In</span>
                    <Badge variant={user.googleLinked ? "success" : "neutral"}>
                      {user.googleLinked ? "Linked" : "Not linked"}
                    </Badge>
                  </li>
                  <li className="ic-meta-item">
                    <span className="ic-meta-label">Password Sign-In</span>
                    <span>{user.hasPassword ? "Enabled" : "Google Only (no password set)"}</span>
                  </li>
                </ul>

                {!user.hasPassword ? (
                  <div className="ic-alert ic-alert-info">
                    You signed in with Google and do not have a password yet.{" "}
                    <Link to="/forgot-password" className="ic-link">
                      Set a password via Forgot Password
                    </Link>
                    .
                  </div>
                ) : null}

                <div className="ic-account-form-actions">
                  <Button type="submit" variant="primary" loading={saving}>
                    {saving ? "Saving..." : "Save Profile"}
                  </Button>
                </div>
              </form>
            </div>
          ) : null}

          {activeTab === "addresses" ? <AddressesSection /> : null}
          {activeTab === "security" ? <SecuritySection user={user} /> : null}
          {activeTab === "preferences" ? <PreferencesSection user={user} /> : null}
          {activeTab === "help" ? <HelpSection /> : null}
        </div>
      </div>
    </section>
  );
}
