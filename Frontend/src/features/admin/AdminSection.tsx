import type { ReactElement } from "react";
import { Route, Routes } from "react-router-dom";
import { NotificationsPage } from "../notifications/NotificationsPage";
import { AdminLayout } from "./components/AdminLayout";
import { AdminNotFoundPage } from "./pages/AdminNotFoundPage";
import { AdminAuditLogsPage } from "./pages/AdminAuditLogsPage";
import { AdminBannersPage } from "./pages/AdminBannersPage";
import { AdminCategoriesPage } from "./pages/AdminCategoriesPage";
import { AdminCollectionsPage } from "./pages/AdminCollectionsPage";
import { AdminContentPage } from "./pages/AdminContentPage";
import { AdminCouponsPage } from "./pages/AdminCouponsPage";
import { AdminCustomerDetailPage } from "./pages/AdminCustomerDetailPage";
import { AdminCustomersPage } from "./pages/AdminCustomersPage";
import { AdminDashboardPage } from "./pages/AdminDashboardPage";
import { AdminInventoryPage } from "./pages/AdminInventoryPage";
import { AdminOrderDetailPage } from "./pages/AdminOrderDetailPage";
import { AdminOrderPrintPage } from "./pages/AdminOrderPrintPage";
import { AdminOrdersPage } from "./pages/AdminOrdersPage";
import { AdminProductFormPage } from "./pages/AdminProductFormPage";
import { AdminProductsPage } from "./pages/AdminProductsPage";
import { AdminProfilePage } from "./pages/AdminProfilePage";
import { AdminReturnExchangeDetailPage } from "./pages/AdminReturnExchangeDetailPage";
import { AdminReturnExchangePage } from "./pages/AdminReturnExchangePage";
import { AdminSaleCampaignDetailPage } from "./pages/AdminSaleCampaignDetailPage";
import { AdminSaleCampaignFormPage } from "./pages/AdminSaleCampaignFormPage";
import { AdminSaleCampaignsPage } from "./pages/AdminSaleCampaignsPage";
import { AdminSettingsPage } from "./pages/AdminSettingsPage";
import { AdminShipmentsPage } from "./pages/AdminShipmentsPage";

export function AdminSection(): ReactElement {
  return (
    <Routes>
      <Route element={<AdminLayout />}>
        <Route index element={<AdminDashboardPage />} />
        <Route path="orders" element={<AdminOrdersPage />} />
        <Route path="shipments" element={<AdminShipmentsPage />} />
        <Route path="return-exchange" element={<AdminReturnExchangePage />} />
        <Route path="return-exchange/:id" element={<AdminReturnExchangeDetailPage />} />
        <Route path="orders/:id" element={<AdminOrderDetailPage />} />
        <Route
          path="orders/:id/invoice"
          element={<AdminOrderPrintPage mode="invoice" />}
        />
        <Route
          path="orders/:id/packing-slip"
          element={<AdminOrderPrintPage mode="packing-slip" />}
        />
        <Route path="customers" element={<AdminCustomersPage />} />
        <Route path="customers/:id" element={<AdminCustomerDetailPage />} />
        <Route path="coupons" element={<AdminCouponsPage />} />
        <Route path="sale-campaigns" element={<AdminSaleCampaignsPage />} />
        <Route path="sale-campaigns/new" element={<AdminSaleCampaignFormPage />} />
        <Route path="sale-campaigns/:id" element={<AdminSaleCampaignDetailPage />} />
        <Route path="sale-campaigns/:id/edit" element={<AdminSaleCampaignFormPage />} />
        <Route path="banners" element={<AdminBannersPage />} />
        <Route path="content" element={<AdminContentPage />} />
        <Route path="shipping" element={<AdminSettingsPage sectionMode="shipping" />} />
        <Route path="settings" element={<AdminSettingsPage />} />
        <Route path="profile" element={<AdminProfilePage />} />
        <Route path="products" element={<AdminProductsPage />} />
        <Route path="products/new" element={<AdminProductFormPage />} />
        <Route path="products/:id/edit" element={<AdminProductFormPage />} />
        <Route path="inventory" element={<AdminInventoryPage />} />
        <Route path="categories" element={<AdminCategoriesPage />} />
        <Route path="collections" element={<AdminCollectionsPage />} />
        <Route path="audit-logs" element={<AdminAuditLogsPage />} />
        <Route path="notifications" element={<NotificationsPage scope="admin" />} />
        <Route path="*" element={<AdminNotFoundPage />} />
      </Route>
    </Routes>
  );
}
