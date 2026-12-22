import type { ReactElement } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAppSelector } from "../../../app/hooks";
import { Skeleton } from "../../shared/components/Skeleton";

export function ProtectedRoute(): ReactElement {
  const { user, status } = useAppSelector((state) => state.auth);
  const location = useLocation();

  if (status === "idle" || (status === "loading" && !user)) {
    return (
      <div style={{ padding: "var(--space-6)", maxWidth: "720px", margin: "0 auto" }}>
        <Skeleton variant="profile" />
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

  return <Outlet />;
}
