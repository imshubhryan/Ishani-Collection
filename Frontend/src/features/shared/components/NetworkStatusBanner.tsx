import { useEffect, useState, type ReactElement } from "react";

interface MaintenanceDetail {
  active?: boolean;
  message?: string;
}

export function NetworkStatusBanner(): ReactElement | null {
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine === false : false
  );
  const [reconnecting, setReconnecting] = useState(false);
  const [maintenanceMsg, setMaintenanceMsg] = useState<string | null>(null);

  useEffect(() => {
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const handleOffline = (): void => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      setReconnecting(false);
      setIsOffline(true);
    };

    const handleOnline = (): void => {
      setIsOffline(false);
      setReconnecting(true);
      if (typeof CustomEvent !== "undefined") {
        window.dispatchEvent(new CustomEvent("ishani:reconnected"));
      }
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        setReconnecting(false);
      }, 3500);
    };

    const handleMaintenance = (event: Event): void => {
      const custom = event as CustomEvent<MaintenanceDetail>;
      if (custom.detail?.active) {
        setMaintenanceMsg(
          custom.detail.message ||
            "Service is temporarily unavailable or undergoing maintenance. Please try again shortly."
        );
      } else {
        setMaintenanceMsg(null);
      }
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    window.addEventListener("ishani:maintenance", handleMaintenance);

    return () => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("ishani:maintenance", handleMaintenance);
    };
  }, []);

  if (!isOffline && !reconnecting && !maintenanceMsg) {
    return null;
  }

  if (isOffline) {
    return (
      <div className="ic-network-banner ic-network-banner-offline" role="status" aria-live="polite">
        <span>
          You are currently offline. Check your internet connection — your form entries stay on this page.
        </span>
      </div>
    );
  }

  if (reconnecting) {
    return (
      <div className="ic-network-banner ic-network-banner-reconnecting" role="status" aria-live="polite">
        <span>Connection restored. Reconnecting...</span>
      </div>
    );
  }

  return (
    <div className="ic-network-banner ic-network-banner-maintenance" role="alert">
      <span>{maintenanceMsg}</span>
      <button
        type="button"
        className="ic-network-banner-dismiss"
        onClick={() => setMaintenanceMsg(null)}
        aria-label="Dismiss maintenance notice"
      >
        Dismiss
      </button>
    </div>
  );
}
