import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from "react";
import { Link } from "react-router-dom";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { Select } from "../../shared/components/Select";
import { Skeleton } from "../../shared/components/Skeleton";
import { useDocumentTitle } from "../../shared/hooks/useDocumentTitle";
import { useToast } from "../../shared/state/toastContext";
import { adminService } from "../services/admin.service";
import type { AdminOrder, PaginationMeta } from "../types/admin.types";

type ShipmentBucket = "all" | "delayed" | "failed" | "rto";

export function AdminShipmentsPage(): ReactElement {
  useDocumentTitle("Shipments — Ishani Collection Admin");
  const { showToast } = useToast();

  const [items, setItems] = useState<AdminOrder[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [bucket, setBucket] = useState<ShipmentBucket>("all");
  const [status, setStatus] = useState("");
  const [courier, setCourier] = useState("");
  const [awb, setAwb] = useState("");
  const [orderNumber, setOrderNumber] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);

  const loadShipments = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminService.getShipments({
        page,
        limit: 20,
        bucket,
        status: status.trim() || undefined,
        courier: courier.trim() || undefined,
        awb: awb.trim() || undefined,
        orderNumber: orderNumber.trim() || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
      });
      setItems(res.items);
      setPagination(res.pagination);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load shipments.");
    } finally {
      setLoading(false);
    }
  }, [page, bucket, status, courier, awb, orderNumber, fromDate, toDate]);

  useEffect(() => {
    void loadShipments();
  }, [loadShipments]);

  const handleFilterSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    setPage(1);
    void loadShipments();
  };

  const handleSync = async (orderId: string): Promise<void> => {
    if (busyId) return;
    setBusyId(orderId);
    try {
      await adminService.syncShiprocketTracking(orderId);
      showToast("Shipment tracking synced.", "success");
      await loadShipments();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Tracking sync failed.", "error");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section aria-labelledby="admin-shipments-title">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Operational Fulfillment</p>
          <h1 id="admin-shipments-title" className="ic-page-title">
            Shipments
          </h1>
          <p className="ic-card-subtitle">
            Operational Shiprocket fulfillment: sync tracking, open order shipment controls, and access labels or manifests.
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => void loadShipments()}
          disabled={loading}
        >
          Refresh
        </Button>
      </header>

      <div className="ic-card" style={{ marginBottom: "var(--space-4)" }}>
        <form
          onSubmit={handleFilterSubmit}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
            gap: "var(--space-3)",
            alignItems: "end",
          }}
        >
          <Select
            id="ship-bucket"
            label="View"
            value={bucket}
            onChange={(e) => {
              setBucket(e.target.value as ShipmentBucket);
              setPage(1);
            }}
            options={[
              { value: "all", label: "All Shipments" },
              { value: "delayed", label: "Delayed (> 3 days)" },
              { value: "failed", label: "Sync / Booking Errors" },
              { value: "rto", label: "RTO Shipments" },
            ]}
          />
          <Input
            id="ship-order"
            label="Order Number"
            value={orderNumber}
            onChange={(e) => setOrderNumber(e.target.value)}
            placeholder="Search order #"
          />
          <Input
            id="ship-awb"
            label="AWB Code"
            value={awb}
            onChange={(e) => setAwb(e.target.value)}
            placeholder="Search AWB"
          />
          <Input
            id="ship-courier"
            label="Courier"
            value={courier}
            onChange={(e) => setCourier(e.target.value)}
            placeholder="e.g. Delhivery"
          />
          <Input
            id="ship-status"
            label="Shipment Status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            placeholder="e.g. In Transit"
          />
          <Input
            id="ship-from"
            label="From Date"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
          <Input
            id="ship-to"
            label="To Date"
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
          <Button type="submit" variant="primary" size="sm">
            Apply Filters
          </Button>
        </form>
      </div>

      {loading && items.length === 0 ? (
        <Skeleton variant="table" count={5} />
      ) : error ? (
        <ErrorState
          title="Could not load shipments"
          message={error}
          onRetry={() => void loadShipments()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          eyebrow="No Shipments"
          title="No matching Shiprocket shipments"
          description="Create a shipment from an eligible order detail page or adjust your filters."
        />
      ) : (
        <div className="ic-card">
          <div style={{ overflowX: "auto" }}>
            <table className="ic-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer / Destination</th>
                  <th>AWB &amp; Courier</th>
                  <th>Status</th>
                  <th>Documents</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((ord) => {
                  const ship = ord.shipment;
                  const awbCode = ship?.awbCode || ord.tracking?.trackingNumber || "";
                  return (
                    <tr key={ord._id}>
                      <td>
                        <Link to={`/admin/orders/${ord._id}`} className="ic-link">
                          #{ord.orderNumber}
                        </Link>
                        <div className="ic-helper" style={{ margin: 0 }}>
                          {new Date(ord.createdAt).toLocaleDateString("en-IN")}
                        </div>
                      </td>
                      <td>
                        <div>{ord.shippingAddress?.fullName || "—"}</div>
                        <div className="ic-helper" style={{ margin: 0 }}>
                          {ord.shippingAddress?.city} {ord.shippingAddress?.pincode}
                        </div>
                      </td>
                      <td>
                        <div>{awbCode || "Pending AWB"}</div>
                        <div className="ic-helper" style={{ margin: 0 }}>
                          {ship?.courierName || ord.tracking?.courier || "Shiprocket Lite"}
                        </div>
                      </td>
                      <td>
                        <Badge
                          variant={
                            ship?.lastError || ship?.status === "CANCELLED"
                              ? "error"
                              : ship?.status?.toLowerCase().includes("delivered")
                                ? "success"
                                : "primary"
                          }
                        >
                          {ship?.status || "NEW"}
                        </Badge>
                        {ship?.lastError ? (
                          <div className="ic-helper" style={{ color: "var(--color-error, #991b1b)", margin: "2px 0 0" }}>
                            {ship.lastError}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
                          {ship?.labelUrl ? (
                            <a
                              href={ship.labelUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="ic-link"
                            >
                              Label
                            </a>
                          ) : null}
                          {ship?.manifestUrl ? (
                            <a
                              href={ship.manifestUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="ic-link"
                            >
                              Manifest
                            </a>
                          ) : null}
                          {!ship?.labelUrl && !ship?.manifestUrl ? "—" : null}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={
                              busyId === ord._id ||
                              ship?.status === "CANCELLED" ||
                              !(awbCode || ship?.shipmentId)
                            }
                            loading={busyId === ord._id}
                            title={
                              ship?.status === "CANCELLED"
                                ? "Cancelled shipments cannot be synced"
                                : !(awbCode || ship?.shipmentId)
                                  ? "Book a shipment before syncing tracking"
                                  : "Fetch latest tracking from Shiprocket"
                            }
                            onClick={() => void handleSync(ord._id)}
                          >
                            Sync
                          </Button>
                          <Link
                            to={`/admin/orders/${ord._id}`}
                            className="ic-btn ic-btn-secondary ic-btn-sm"
                            title="Open order shipment management (Create, AWB, Label, Manifest)"
                          >
                            Manage
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {pagination.totalPages > 1 ? (
            <div
              className="ic-row-between"
              style={{ marginTop: "var(--space-4)", gap: "var(--space-2)" }}
            >
              <span className="ic-helper">
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} shipments)
              </span>
              <div style={{ display: "flex", gap: "var(--space-2)" }}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
