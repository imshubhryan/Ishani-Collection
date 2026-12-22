import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from "react";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { Input } from "../../shared/components/Input";
import { Select } from "../../shared/components/Select";
import { useDebouncedValue } from "../../shared/hooks/useDebounce";
import { formatPaiseToInr } from "../../shared/utils/formatCurrency";
import { AdminDataTable } from "../components/AdminDataTable";
import { adminService } from "../services/admin.service";
import type { AdminCustomer } from "../types/admin.types";

const STATUS_OPTIONS = [
  { label: "All Statuses", value: "all" },
  { label: "Active", value: "active" },
  { label: "Blocked", value: "blocked" },
] as const;

export function AdminCustomersPage(): ReactElement {
  const [customers, setCustomers] = useState<AdminCustomer[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "blocked">("all");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadCustomers = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminService.getCustomers({
        page,
        limit: 20,
        search: search || undefined,
        status: statusFilter,
      });
      setCustomers(res.items);
      setTotalPages(res.pagination.totalPages);
      setTotal(res.pagination.total);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load customers.");
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const debouncedSearch = useDebouncedValue(searchInput, 300);

  useEffect(() => {
    const trimmed = debouncedSearch.trim();
    if (trimmed !== search) {
      setPage(1);
      setSearch(trimmed);
    }
  }, [debouncedSearch, search]);

  const handleSearchSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  return (
    <section aria-labelledby="admin-customers-title" className="ic-admin-stack">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Shoppers &amp; Accounts</p>
          <h1 id="admin-customers-title" className="ic-page-title">
            Customers ({total})
          </h1>
          <p className="ic-card-subtitle">
            View shopper accounts, order history, and manage account access.
          </p>
        </div>
      </header>

      <div className="ic-card">
        <form onSubmit={handleSearchSubmit} className="ic-admin-filter-grid">
          <Input
            id="customer-search"
            label="Search"
            placeholder="Search customers by name or email"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          <Select
            id="customer-status-filter"
            label="Account Status"
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value as "all" | "active" | "blocked");
            }}
            options={[...STATUS_OPTIONS]}
          />
          <div style={{ display: "flex", alignItems: "flex-end", gap: "var(--space-2)" }}>
            <Button type="submit" variant="primary" size="sm">
              Apply
            </Button>
            {(search || statusFilter !== "all") && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearchInput("");
                  setSearch("");
                  setStatusFilter("all");
                  setPage(1);
                }}
              >
                Reset
              </Button>
            )}
          </div>
        </form>
      </div>

      <AdminDataTable
        rows={customers}
        getRowId={(c) => c.id}
        loading={loading}
        error={error}
        onRetry={() => void loadCustomers()}
        errorTitle="Could not load customers"
        emptyTitle="No customers found"
        emptyDescription="Try clearing your search or status filters."
        refreshingLabel="Updating customers..."
        columns={[
          { key: "name", label: "Name", render: (c) => <strong>{c.name}</strong> },
          { key: "email", label: "Email", render: (c) => c.email },
          {
            key: "verified",
            label: "Verified",
            render: (c) => (
              <Badge variant={c.emailVerified ? "success" : "warning"}>
                {c.emailVerified ? "Verified" : "Unverified"}
              </Badge>
            ),
          },
          {
            key: "status",
            label: "Status",
            render: (c) => (
              <Badge variant={c.isActive ? "success" : "error"}>
                {c.isActive ? "Active" : "Blocked"}
              </Badge>
            ),
          },
          { key: "orders", label: "Orders", render: (c) => c.orderCount ?? 0 },
          {
            key: "spent",
            label: "Total Spent",
            render: (c) => formatPaiseToInr(c.totalSpentPaise ?? 0),
          },
          {
            key: "joined",
            label: "Joined",
            render: (c) => new Date(c.createdAt).toLocaleDateString("en-IN"),
          },
          {
            key: "action",
            label: "Action",
            render: (c) => (
              <Button to={`/admin/customers/${c.id}`} variant="secondary" size="sm">
                View
              </Button>
            ),
          },
        ]}
        pagination={{ page, totalPages, onPageChange: setPage }}
      />
    </section>
  );
}
