import type { ReactElement } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAppSelector } from "../../../app/hooks";
import { getAdminSkeletonVariant } from "../../admin/adminSkeletonRoute";
import { ErrorState } from "../../shared/components/ErrorState";
import { Skeleton } from "../../shared/components/Skeleton";

export function AdminRoute(): ReactElement {
  const { user, status } = useAppSelector((state) => state.auth);
  const location = useLocation();

  if (status === "idle" || (status === "loading" && !user)) {
    const variant = getAdminSkeletonVariant(location.pathname);
    return (
      <div style={{ padding: "var(--space-6)", maxWidth: "1200px", margin: "0 auto" }}>
        <Skeleton variant={variant} count={6} />
      </div>
    );
  }

  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }

  if (user.role !== "admin") {
    return (
      <div style={{ padding: "var(--space-8) var(--space-4)", maxWidth: "680px", margin: "0 auto" }}>
        <ErrorState
          title="Permission Denied"
          message="You do not have permission to access the admin area."
          homeFallback
        />
      </div>
    );
  }

  return <Outlet />;
}
