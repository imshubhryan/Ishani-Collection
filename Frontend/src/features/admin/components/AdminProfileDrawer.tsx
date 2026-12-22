import { useEffect, useRef, useState, type ReactElement } from "react";
import type { User } from "../../auth/types/auth.types";
import { AppIcon } from "../../shared/components/AppIcon";
import { Avatar } from "../../shared/components/Avatar";
import { Badge } from "../../shared/components/Badge";
import { useFocusTrap } from "../../shared/hooks/useFocusTrap";
import { AdminProfilePage } from "../pages/AdminProfilePage";
import { AdminSettingsPage } from "../pages/AdminSettingsPage";

interface AdminProfileDrawerProps {
  open: boolean;
  user: User | null;
  onClose: () => void;
}

export function AdminProfileDrawer({
  open,
  user,
  onClose,
}: AdminProfileDrawerProps): ReactElement | null {
  const [activeTab, setActiveTab] = useState<"profile" | "settings">("profile");
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const drawerPanelRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(open, drawerPanelRef, onClose, closeBtnRef);

  useEffect(() => {
    if (!open) {
      return;
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open) {
    return null;
  }

  const handleClose = (): void => {
    onClose();
  };

  return (
    <div
      className="ic-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Profile and Settings"
      onClick={handleClose}
    >
      <div
        ref={drawerPanelRef}
        tabIndex={-1}
        className="ic-drawer-panel ic-admin-profile-drawer"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="ic-admin-drawer-head">
          <div className="ic-admin-drawer-identity">
            <Avatar
              src={user?.avatarUrl}
              alt={user?.name ?? "Admin"}
              size="md"
            />
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
                <strong className="ic-admin-drawer-name">{user?.name ?? "Admin"}</strong>
                <Badge variant="primary">Admin</Badge>
              </div>
              {user?.email ? (
                <p className="ic-helper" style={{ margin: 0, overflowWrap: "anywhere" }}>
                  {user.email}
                </p>
              ) : null}
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            className="ic-admin-drawer-close"
            aria-label="Close Profile and Settings"
            title="Close"
            onClick={handleClose}
          >
            <AppIcon name="close-line" size={20} />
          </button>
        </div>

        <div className="ic-admin-drawer-tabs" role="tablist" aria-label="Profile and Settings sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "profile"}
            className={`ic-admin-drawer-tab ${activeTab === "profile" ? "is-active" : ""}`}
            onClick={() => setActiveTab("profile")}
          >
            Profile &amp; Password
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "settings"}
            className={`ic-admin-drawer-tab ${activeTab === "settings" ? "is-active" : ""}`}
            title="Manage store contact and social links"
            onClick={() => setActiveTab("settings")}
          >
            Store Settings
          </button>
        </div>

        <div className="ic-admin-drawer-body">
          {activeTab === "profile" ? <AdminProfilePage /> : <AdminSettingsPage sectionMode="store" />}
        </div>
      </div>
    </div>
  );
}
