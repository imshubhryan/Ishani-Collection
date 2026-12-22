import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from "react";
import { ApiError } from "../../shared/api/apiClient";
import { invalidatePublicProductsCache } from "../../shared/api/publicProducts.service";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { Select } from "../../shared/components/Select";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { formatPaiseToInr } from "../../shared/utils/formatCurrency";
import { adminService } from "../services/admin.service";
import type { AdminSaleCampaign, SaleCampaignStatus } from "../types/admin.types";

const STATUS_BADGE: Record<
  SaleCampaignStatus,
  "neutral" | "warning" | "success" | "error"
> = {
  draft: "neutral",
  scheduled: "warning",
  active: "success",
  expired: "error",
  inactive: "neutral",
};

const TARGET_LABEL: Record<AdminSaleCampaign["targetType"], string> = {
  products: "Selected Products",
  categories: "Selected Categories",
  collections: "Selected Collections",
  all: "All Products",
};

export function AdminSaleCampaignsPage(): ReactElement {
  const { showToast } = useToast();

  const [campaigns, setCampaigns] = useState<AdminSaleCampaign[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<SaleCampaignStatus | "">("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminSaleCampaign | null>(null);

  const loadCampaigns = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminService.getSaleCampaigns({
        page,
        limit: 20,
        search: search || undefined,
        status: statusFilter,
      });
      setCampaigns(res.items);
      setTotalPages(res.pagination.totalPages);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load sale campaigns.");
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter]);

  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  const handleToggleActive = async (campaign: AdminSaleCampaign): Promise<void> => {
    if (busyId) return;
    const nextStatus = campaign.status === "active" ? "inactive" : "active";
    setBusyId(campaign._id);
    try {
      await adminService.updateSaleCampaignStatus(campaign._id, nextStatus);
      invalidatePublicProductsCache();
      showToast(
        nextStatus === "active"
          ? `Campaign "${campaign.name}" activated.`
          : `Campaign "${campaign.name}" deactivated.`,
        "success"
      );
      await loadCampaigns();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not update status.", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteConfirm = async (): Promise<void> => {
    if (!deleteTarget || busyId) return;
    setBusyId(deleteTarget._id);
    try {
      const res = await adminService.deleteSaleCampaign(deleteTarget._id);
      invalidatePublicProductsCache();
      showToast(res.message, "success");
      setDeleteTarget(null);
      await loadCampaigns();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not delete campaign.", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleSearchSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  return (
    <section aria-labelledby="admin-sale-campaigns-title" className="ic-admin-stack">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Marketing</p>
          <h1 id="admin-sale-campaigns-title" className="ic-page-title">
            Sale Campaigns
          </h1>
          <p className="ic-card-subtitle">
            Schedule percentage or fixed-amount discounts across products, categories, or collections.
          </p>
        </div>
        <Button variant="primary" size="sm" to="/admin/sale-campaigns/new">
          + New Sale Campaign
        </Button>
      </header>

      <div className="ic-card">
        <form onSubmit={handleSearchSubmit} className="ic-admin-filter-grid">
          <Input
            id="sale-campaign-search"
            label="Search Campaign"
            placeholder="Search campaigns by name"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          <Select
            id="sale-campaign-status-filter"
            label="Status"
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value as SaleCampaignStatus | "");
            }}
            options={[
              { label: "All", value: "" },
              { label: "Active", value: "active" },
              { label: "Scheduled", value: "scheduled" },
              { label: "Draft", value: "draft" },
              { label: "Expired", value: "expired" },
              { label: "Inactive", value: "inactive" },
            ]}
          />
          <div style={{ display: "flex", alignItems: "flex-end", gap: "var(--space-2)" }}>
            <Button type="submit" variant="primary" size="sm">
              Apply
            </Button>
            {(search || statusFilter) && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearchInput("");
                  setSearch("");
                  setStatusFilter("");
                  setPage(1);
                }}
              >
                Reset
              </Button>
            )}
          </div>
        </form>
      </div>

      {loading && campaigns.length === 0 ? (
        <Skeleton variant="table" count={5} />
      ) : error ? (
        <ErrorState
          title="Could not load sale campaigns"
          message={error}
          onRetry={() => void loadCampaigns()}
        />
      ) : campaigns.length === 0 ? (
        <EmptyState
          eyebrow="Marketing"
          title="No sale campaigns yet"
          description="Create a scheduled or active sale campaign to discount selected textiles."
          actionLabel="+ New Sale Campaign"
          actionTo="/admin/sale-campaigns/new"
        />
      ) : (
        <div className="ic-card">
          <div className="ic-admin-table-wrap">
            <table className="ic-admin-table">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Discount</th>
                  <th>Targeting</th>
                  <th>Schedule</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map((c) => (
                  <tr key={c._id}>
                    <td data-label="Campaign">
                      <strong>{c.name}</strong>
                      {c.description ? (
                        <div className="ic-helper">{c.description}</div>
                      ) : null}
                    </td>
                    <td data-label="Discount">
                      {c.discountType === "percentage"
                        ? `${c.discountValue}% OFF`
                        : `${formatPaiseToInr(c.discountValue)} OFF`}
                    </td>
                    <td data-label="Targeting">{TARGET_LABEL[c.targetType]}</td>
                    <td data-label="Schedule">
                      <div className="ic-helper">
                        {new Date(c.startsAt).toLocaleString("en-IN")}
                        <br />
                        to {new Date(c.endsAt).toLocaleString("en-IN")}
                      </div>
                    </td>
                    <td data-label="Status">
                      <Badge variant={STATUS_BADGE[c.effectiveStatus]}>
                        {c.effectiveStatus}
                      </Badge>
                    </td>
                    <td data-label="Actions">
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        <Button
                          variant="secondary"
                          size="sm"
                          to={`/admin/sale-campaigns/${c._id}`}
                        >
                          Details
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          to={`/admin/sale-campaigns/${c._id}/edit`}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="text"
                          size="sm"
                          disabled={busyId === c._id}
                          onClick={() => void handleToggleActive(c)}
                        >
                          {c.status === "active" ? "Deactivate" : "Activate"}
                        </Button>
                        <Button
                          variant="text"
                          size="sm"
                          disabled={busyId === c._id}
                          onClick={() => setDeleteTarget(c)}
                        >
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 ? (
            <div className="ic-row-between" style={{ marginTop: "var(--space-4)" }}>
              <span className="ic-helper">
                Page {page} of {totalPages}
              </span>
              <div style={{ display: "flex", gap: "var(--space-2)" }}>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Sale Campaign"
        description={
          deleteTarget
            ? `Delete "${deleteTarget.name}"? Campaigns linked to historical orders are archived to preserve order snapshots.`
            : undefined
        }
        confirmLabel={busyId ? "Deleting..." : "Delete Campaign"}
        confirmDisabled={Boolean(busyId)}
        confirmLoading={Boolean(busyId)}
        onConfirm={() => void handleDeleteConfirm()}
        onClose={() => {
          if (!busyId) setDeleteTarget(null);
        }}
      />
    </section>
  );
}
