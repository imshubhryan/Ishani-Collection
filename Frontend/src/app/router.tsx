import { lazy, Suspense, type ReactElement } from "react";
import { createBrowserRouter, useLocation } from "react-router-dom";
import { getAdminSkeletonVariant } from "../features/admin/adminSkeletonRoute";
import { AdminRoute } from "../features/auth/components/AdminRoute";
import { AuthLayout } from "../features/auth/components/AuthLayout";
import { ProtectedRoute } from "../features/auth/components/ProtectedRoute";
import { ForgotPasswordPage } from "../features/auth/pages/ForgotPasswordPage";
import { LoginPage } from "../features/auth/pages/LoginPage";
import { RegisterPage } from "../features/auth/pages/RegisterPage";
import { ResetPasswordPage } from "../features/auth/pages/ResetPasswordPage";
import { VerifyEmailPage } from "../features/auth/pages/VerifyEmailPage";
import { Layout } from "../features/shared/components/Layout";
import { RouteSuspenseFallback } from "../features/shared/components/NavigationProgress";
import { HomePage } from "./HomePage";
import { NotFoundPage } from "./NotFoundPage";

const ShopPage = lazy(() =>
  import("../features/products/pages/ShopPage").then((m) => ({
    default: m.ShopPage,
  }))
);

const SalePage = lazy(() =>
  import("../features/products/pages/SalePage").then((m) => ({
    default: m.SalePage,
  }))
);

const ProductDetailPage = lazy(() =>
  import("../features/products/pages/ProductDetailPage").then((m) => ({
    default: m.ProductDetailPage,
  }))
);

const SearchPage = lazy(() =>
  import("../features/products/pages/SearchPage").then((m) => ({
    default: m.SearchPage,
  }))
);

const WishlistPage = lazy(() =>
  import("../features/products/pages/WishlistPage").then((m) => ({
    default: m.WishlistPage,
  }))
);

const CartPage = lazy(() =>
  import("../features/cart/pages/CartPage").then((m) => ({
    default: m.CartPage,
  }))
);

const CheckoutPage = lazy(() =>
  import("../features/cart/pages/CheckoutPage").then((m) => ({
    default: m.CheckoutPage,
  }))
);

const OrderConfirmationPage = lazy(() =>
  import("../features/orders/pages/OrderConfirmationPage").then((m) => ({
    default: m.OrderConfirmationPage,
  }))
);

const AccountHubPage = lazy(() =>
  import("../features/account/pages/AccountHubPage").then((m) => ({
    default: m.AccountHubPage,
  }))
);

const MyOrdersPage = lazy(() =>
  import("../features/account/pages/MyOrdersPage").then((m) => ({
    default: m.MyOrdersPage,
  }))
);

const CustomerOrderDetailPage = lazy(() =>
  import("../features/account/pages/CustomerOrderDetailPage").then((m) => ({
    default: m.CustomerOrderDetailPage,
  }))
);

const NotificationsPage = lazy(() =>
  import("../features/notifications/NotificationsPage").then((m) => ({
    default: m.NotificationsPage,
  }))
);

const StoreInfoPage = lazy(() =>
  import("./StoreInfoPage").then((m) => ({
    default: m.StoreInfoPage,
  }))
);

const FaqPage = lazy(() =>
  import("../features/store/pages/FaqPage").then((m) => ({
    default: m.FaqPage,
  }))
);

const ContactPage = lazy(() =>
  import("../features/store/pages/ContactPage").then((m) => ({
    default: m.ContactPage,
  }))
);

const ReturnExchangePage = lazy(() =>
  import("../features/returnExchange/pages/ReturnExchangePage").then((m) => ({
    default: m.ReturnExchangePage,
  }))
);

const AdminSection = lazy(() =>
  import("../features/admin/AdminSection").then((m) => ({
    default: m.AdminSection,
  }))
);

function AdminSuspense({ children }: { children: ReactElement }): ReactElement {
  const location = useLocation();
  const variant = getAdminSkeletonVariant(location.pathname);

  return (
    <Suspense
      fallback={
        <div style={{ padding: "var(--space-6)", maxWidth: "1200px", margin: "0 auto" }}>
          <RouteSuspenseFallback variant={variant} count={6} />
        </div>
      }
    >
      {children}
    </Suspense>
  );
}

export const router = createBrowserRouter([
  {
    path: "/admin/*",
    element: <AdminRoute />,
    children: [
      {
        path: "*",
        element: (
          <AdminSuspense>
            <AdminSection />
          </AdminSuspense>
        ),
      },
    ],
  },
  {
    path: "/",
    element: <Layout />,
    children: [
      {
        index: true,
        element: <HomePage />,
      },
      {
        path: "shop",
        element: <ShopPage />,
      },
      {
        path: "sale",
        element: <SalePage />,
      },
      {
        path: "products/:slug",
        element: <ProductDetailPage />,
      },
      {
        path: "search",
        element: <SearchPage />,
      },
      {
        path: "wishlist",
        element: <WishlistPage />,
      },
      {
        path: "cart",
        element: <CartPage />,
      },
      {
        path: "checkout",
        element: <CheckoutPage />,
      },
      {
        path: "order-confirmation",
        element: <OrderConfirmationPage />,
      },
      {
        path: "about",
        element: <StoreInfoPage kind="about" />,
      },
      {
        path: "contact",
        element: <ContactPage />,
      },
      {
        path: "faq",
        element: <FaqPage />,
      },
      {
        path: "shipping-policy",
        element: <StoreInfoPage kind="shipping" />,
      },
      {
        path: "return-policy",
        element: <StoreInfoPage kind="returns" />,
      },
      {
        path: "return-exchange",
        element: <ReturnExchangePage />,
      },
      {
        path: "privacy-policy",
        element: <StoreInfoPage kind="privacy" />,
      },
      {
        path: "terms",
        element: <StoreInfoPage kind="terms" />,
      },
      {
        element: <ProtectedRoute />,
        children: [
          {
            path: "account",
            element: <AccountHubPage />,
          },
          {
            path: "account/orders",
            element: <MyOrdersPage />,
          },
          {
            path: "account/orders/:orderId",
            element: <CustomerOrderDetailPage />,
          },
          {
            path: "account/notifications",
            element: <NotificationsPage scope="customer" />,
          },
        ],
      },
      {
        path: "*",
        element: <NotFoundPage />,
      },
    ],
  },
  {
    element: <AuthLayout />,
    children: [
      {
        path: "/register",
        element: <RegisterPage />,
      },
      {
        path: "/verify-email",
        element: <VerifyEmailPage />,
      },
      {
        path: "/login",
        element: <LoginPage />,
      },
      {
        path: "/forgot-password",
        element: <ForgotPasswordPage />,
      },
      {
        path: "/reset-password",
        element: <ResetPasswordPage />,
      },
    ],
  },
]);
