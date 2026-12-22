import { Suspense, type ReactElement } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useRouteSeoMetadata } from "../hooks/useDocumentTitle";
import { BottomNav } from "./BottomNav";
import { ErrorBoundary } from "./ErrorBoundary";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { NavigationProgress, RouteSuspenseFallback } from "./NavigationProgress";
import { NetworkStatusBanner } from "./NetworkStatusBanner";
import { SaleAnnouncementMarquee } from "./SaleAnnouncementMarquee";

export function Layout(): ReactElement {
  useRouteSeoMetadata();
  const location = useLocation();

  return (
    <div className="ic-shell">
      <a href="#main-content" className="ic-skip-link">
        Skip to main content
      </a>
      <NavigationProgress />
      <Header />
      <SaleAnnouncementMarquee />
      <NetworkStatusBanner />
      <main id="main-content" tabIndex={-1} className="ic-main">
        <ErrorBoundary resetKey={`${location.pathname}${location.search}`}>
          <Suspense fallback={<RouteSuspenseFallback variant="card" count={6} />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
      <Footer />
      <BottomNav />
    </div>
  );
}
