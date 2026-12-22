import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from "react";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { Select } from "../../shared/components/Select";
import { Skeleton } from "../../shared/components/Skeleton";
import { adminService } from "../services/admin.service";
import type { AuditLogItem } from "../types/admin.types";

const ENTITY_OPTIONS = [
  { label: "All Entities", value: "" },
  { label: "Product", value: "product" },
  { label: "Category", value: "category" },
  { label: "Collection", value: "collection" },
  { label: "Inventory", value: "inventory" },
  { label: "Order", value: "order" },
  { label: "Customer", value: "customer" },
  { label: "Coupon", value: "coupon" },
  { label: "Banner", value: "banner" },
  { label: "Content", value: "content" },
  { label: "Settings", value: "settings" },
  { label: "Auth", value: "auth" },
] as const;

const formatAuditAction = (action: string): string => {
  switch (action) {
    case "SETTINGS_UPDATE":
      return "Setting Updated";
    case "SETTINGS_CREATE":
      return "Setting Created";
    case "SETTINGS_DELETE":
      return "Setting Deleted";
    case "ANNOUNCEMENT_UPDATE":
      return "Announcement Updated";
    case "LOW_STOCK_THRESHOLD_UPDATE":
      return "Low Stock Threshold Updated";
    default:
      return action;
  }
};

const summarizeSnapshot = (snapshot: Record<string, unknown> | null): string[] => {
  if (!snapshot || Object.keys(snapshot).length === 0) {
    return ["—"];
  }
  return Object.entries(snapshot).map(([key, value]) => {
    const formattedValue =
      value === null || value === undefined || value === ""
        ? "empty"
        : typeof value === "object"
          ? JSON.stringify(value)
          : String(value);
    return `${key}: ${formattedValue}`;
  });
};

export function AdminAuditLogsPage(): ReactElement {
  const [section, setSection] = useState<"all" | "settings">("all");
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [entityType, setEntityType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedLog, setSelectedLog] = useState<AuditLogItem | null>(null);

  const effectiveEntityType = section === "settings" ? "settings" : entityType;

  const loadLogs = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const response = await adminService.getAuditLogs({
        page,
        limit: 20,
        entityType: effectiveEntityType || undefined,
        search: search || undefined,
        from: from || undefined,
        to: to || undefined,
      });
      setItems(response.items);
      setTotalPages(response.pagination.totalPages);
      setTotal(response.pagination.total);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Could not load audit log records.");
      }
    } finally {
      setLoading(false);
    }
  }, [page, effectiveEntityType, search, from, to]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const handleFilterSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const handleReset = (): void => {
    setSearchInput("");
    setSearch("");
    setEntityType("");
    setFrom("");
    setTo("");
    setPage(1);
  };

  return (
    <section aria-labelledby="audit-logs-title">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Security &amp; Compliance</p>
          <h1 id="audit-logs-title" className="ic-page-title">
            Audit Log
          </h1>
          <p className="ic-card-subtitle">
            Read-only history of admin create, update, status, refund, block, and settings events.
          </p>
        </div>
        <Badge variant="primary">{total} Entries</Badge>
      </header>

      <div className="ic-admin-audit-tabs" role="tablist" aria-label="Audit log sections">
        <Button
          type="button"
          role="tab"
          aria-selected={section === "all"}
          variant={section === "all" ? "primary" : "secondary"}
          size="sm"
          onClick={() => {
            setSection("all");
            setPage(1);
          }}
        >
          All Activity
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={section === "settings"}
          variant={section === "settings" ? "primary" : "secondary"}
          size="sm"
          onClick={() => {
            setSection("settings");
            setPage(1);
          }}
        >
          Settings
        </Button>
      </div>

      <div className="ic-card" style={{ marginBottom: "var(--space-5)" }}>
        <form className="ic-admin-filter-grid" onSubmit={handleFilterSubmit}>
          <Input
            id="audit-search"
            label="Search Action / Entity ID / IP"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={section === "settings" ? "Filter settings audit actions" : "Filter audit actions"}
          />

          {section === "all" ? (
            <Select
              id="audit-entity"
              label="Entity Type"
              options={ENTITY_OPTIONS}
              value={entityType}
              onChange={(e) => {
                setPage(1);
                setEntityType(e.target.value);
              }}
            />
          ) : null}

          <Input
            id="audit-from"
            label="From Date"
            type="date"
            value={from}
            onChange={(e) => {
              setPage(1);
              setFrom(e.target.value);
            }}
          />

          <Input
            id="audit-to"
            label="To Date"
            type="date"
            value={to}
            onChange={(e) => {
              setPage(1);
              setTo(e.target.value);
            }}
          />

          <div style={{ display: "flex", gap: "var(--space-2)", alignItems: "flex-end" }}>
            <Button type="submit" variant="primary" size="sm">
              Apply
            </Button>
            <Button variant="secondary" size="sm" onClick={handleReset}>
              Reset
            </Button>
          </div>
        </form>
      </div>

      {loading && items.length === 0 ? (
        <Skeleton variant="table" count={6} />
      ) : error ? (
        <ErrorState
          title="Unable to load audit log"
          message={error}
          onRetry={() => void loadLogs()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          eyebrow="Clean Slate"
          title="No audit events match your filters"
          description="Admin actions such as catalogue updates, order transitions, refunds, and customer blocks are logged automatically."
          actionLabel="Reset Filters"
          onAction={handleReset}
        />
      ) : (
        <div className="ic-card">
          {loading ? (
            <div style={{ marginBottom: "var(--space-3)" }}>
              <span className="ic-refresh-pill" aria-live="polite">Updating audit log...</span>
            </div>
          ) : null}
          <div className="ic-admin-table-wrap">
            <table className="ic-admin-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Admin</th>
                  <th>Action</th>
                  {section === "settings" ? (
                    <>
                      <th>Previous Value</th>
                      <th>New Value</th>
                    </>
                  ) : (
                    <>
                      <th>Entity</th>
                      <th>Entity ID</th>
                      <th>IP</th>
                    </>
                  )}
                  <th>Snapshot</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td data-label="Timestamp">
                      {new Date(item.createdAt).toLocaleString("en-IN")}
                    </td>
                    <td data-label="Admin">
                      {item.admin ? (
                        <span>
                          <strong>{item.admin.name}</strong>
                          <span className="ic-helper" style={{ display: "block" }}>
                            {item.admin.email}
                          </span>
                        </span>
                      ) : (
                        <span className="ic-helper">System / Deleted</span>
                      )}
                    </td>
                    <td data-label="Action">
                      <Badge variant="accent">
                        {section === "settings" ? formatAuditAction(item.action) : item.action}
                      </Badge>
                    </td>
                    {section === "settings" ? (
                      <>
                        <td data-label="Previous Value">
                          <div className="ic-admin-diff-list">
                            {summarizeSnapshot(item.before).map((line, idx) => (
                              <span key={idx}>{line}</span>
                            ))}
                          </div>
                        </td>
                        <td data-label="New Value">
                          <div className="ic-admin-diff-list">
                            {summarizeSnapshot(item.after).map((line, idx) => (
                              <span key={idx}>{line}</span>
                            ))}
                          </div>
                        </td>
                      </>
                    ) : (
                      <>
                        <td data-label="Entity">
                          <Badge variant="neutral">{item.entityType}</Badge>
                        </td>
                        <td data-label="Entity ID">
                          <code style={{ fontSize: "var(--text-xs)" }}>{item.entityId}</code>
                        </td>
                        <td data-label="IP">{item.ip}</td>
                      </>
                    )}
                    <td data-label="Snapshot">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setSelectedLog(item)}
                      >
                        Inspect
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="ic-row-between" style={{ marginTop: "var(--space-5)" }}>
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
        </div>
      )}

      <ConfirmDialog
        open={selectedLog !== null}
        title={selectedLog ? `Audit Snapshot: ${selectedLog.action}` : "Audit Snapshot"}
        description={
          selectedLog
            ? `${selectedLog.entityType} (${selectedLog.entityId}) recorded on ${new Date(selectedLog.createdAt).toLocaleString("en-IN")}`
            : undefined
        }
        cancelLabel="Close"
        hideConfirm
        onClose={() => setSelectedLog(null)}
      >
        {selectedLog ? (
          <div style={{ display: "grid", gap: "var(--space-3)" }}>
            <div>
              <p className="ic-label" style={{ marginBottom: "4px" }}>
                Before
              </p>
              <pre className="ic-admin-json-pre">
                {JSON.stringify(selectedLog.before, null, 2)}
              </pre>
            </div>
            <div>
              <p className="ic-label" style={{ marginBottom: "4px" }}>
                After
              </p>
              <pre className="ic-admin-json-pre">
                {JSON.stringify(selectedLog.after, null, 2)}
              </pre>
            </div>
          </div>
        ) : null}
      </ConfirmDialog>
    </section>
  );
}
