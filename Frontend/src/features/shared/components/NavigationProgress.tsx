import { useEffect, useState, type ReactElement } from "react";
import { useLocation, useNavigation } from "react-router-dom";

import { Skeleton, type SkeletonVariant } from "./Skeleton";

const suspenseListeners = new Set<(active: boolean) => void>();
let activeSuspenseCount = 0;

function notifySuspenseListeners(): void {
  const isActive = activeSuspenseCount > 0;
  suspenseListeners.forEach((listener) => listener(isActive));
}

export function useSuspenseLoadingTracker(): void {
  useEffect(() => {
    activeSuspenseCount += 1;
    notifySuspenseListeners();
    return () => {
      activeSuspenseCount = Math.max(0, activeSuspenseCount - 1);
      notifySuspenseListeners();
    };
  }, []);
}

export function RouteSuspenseFallback({
  variant = "card",
  count = 6,
}: {
  variant?: SkeletonVariant;
  count?: number;
}): ReactElement {
  useSuspenseLoadingTracker();
  return <Skeleton variant={variant} count={count} />;
}

export function NavigationProgress(): ReactElement | null {
  const navigation = useNavigation();
  const location = useLocation();
  const [suspenseActive, setSuspenseActive] = useState(() => activeSuspenseCount > 0);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const listener = (active: boolean): void => setSuspenseActive(active);
    suspenseListeners.add(listener);
    return () => {
      suspenseListeners.delete(listener);
    };
  }, []);

  const isLoading = navigation.state !== "idle" || suspenseActive;

  useEffect(() => {
    if (!isLoading) {
      setVisible(false);
      return;
    }

    // Avoid flashing the progress bar for fast/cached transitions.
    const timer = window.setTimeout(() => {
      setVisible(true);
    }, 100);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isLoading, location.pathname, location.search]);

  if (!visible) {
    return null;
  }

  return (
    <div
      className="ic-nav-progress"
      role="progressbar"
      aria-label="Loading page"
      aria-valuetext="Loading"
    />
  );
}
