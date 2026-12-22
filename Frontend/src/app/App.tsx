import { useEffect, useRef, type ReactElement } from "react";
import { Provider } from "react-redux";
import { RouterProvider } from "react-router-dom";
import { fetchCurrentUser } from "../features/auth/state/authSlice";
import { NotificationRealtimeBridge } from "../features/notifications/NotificationRealtimeBridge";
import { ErrorBoundary } from "../features/shared/components/ErrorBoundary";
import { ToastProvider } from "../features/shared/components/Toast";
import { StorefrontUiProvider } from "../features/shared/state/StorefrontUiContext";
import "../styles/notifications.css";
import { useAppDispatch } from "./hooks";
import { router } from "./router";
import { store } from "./store";

function AuthBootstrap(): ReactElement {
  const dispatch = useAppDispatch();
  const hasBootstrappedRef = useRef(false);

  useEffect(() => {
    if (hasBootstrappedRef.current) return;
    hasBootstrappedRef.current = true;
    void dispatch(fetchCurrentUser());
  }, [dispatch]);

  return (
    <>
      <NotificationRealtimeBridge />
      <RouterProvider router={router} />
    </>
  );
}

export function App(): ReactElement {
  return (
    <Provider store={store}>
      <ToastProvider>
        <StorefrontUiProvider>
          <ErrorBoundary>
            <AuthBootstrap />
          </ErrorBoundary>
        </StorefrontUiProvider>
      </ToastProvider>
    </Provider>
  );
}

export default App;
