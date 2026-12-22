import { Suspense, type ReactElement } from "react";
import { Outlet } from "react-router-dom";
import { useRouteSeoMetadata } from "../../shared/hooks/useDocumentTitle";
import { NavigationProgress, RouteSuspenseFallback } from "../../shared/components/NavigationProgress";
import { NetworkStatusBanner } from "../../shared/components/NetworkStatusBanner";

export function AuthLayout(): ReactElement {
  useRouteSeoMetadata();

  return (
    <div className="ic-auth-shell">
      <NavigationProgress />
      <NetworkStatusBanner />
      <main className="ic-auth-main">
        <Suspense fallback={<RouteSuspenseFallback variant="profile" />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
