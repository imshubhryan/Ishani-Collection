import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from "react";
import { Link } from "react-router-dom";
import { returnExchangeApi } from "../../returnExchange/services/returnExchange.service";
import type {
  AdminReturnExchangePolicy,
  AdminReturnExchangeStats,
  ReturnExchangeRequestRecord,
} from "../../returnExchange/types/returnExchange.types";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";

export function AdminReturnExchangePage(): ReactElement {
  const { showToast } = useToast();
  const [tab, setTab] = useState<"requests" | "policy">("requests");
  const [items, setItems] = useState<ReturnExchangeRequestRecord[]>([]);
  const [stats, setStats] = useState<AdminReturnExchangeStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [requestType, setRequestType] = useState("");
  const [internalStatus, setInternalStatus] = useState("");
  const [shipmentStatus, setShipmentStatus] = useState("");
  const [search, setSearch] = useState("");

  const [policy, setPolicy] = useState<AdminReturnExchangePolicy | null>(null);
  const [savingPolicy, setSavingPolicy] = useState(false);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await returnExchangeApi.listAdminRequests({
        requestType: requestType || undefined,
        internalStatus: internalStatus || undefined,
        shipmentStatus: shipmentStatus || undefined,
        search: search.trim() || undefined,
      });
      setItems(res.items);
      setStats(res.stats);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load Return & Exchange requests.");
    } finally {
      setLoading(false);
    }
  }, [requestType, internalStatus, shipmentStatus, search]);

  const loadPolicy = useCallback(async () => {
    try {
      const res = await returnExchangeApi.getAdminPolicy();
      setPolicy(res.policy);
    } catch {
      // handled silently until policy tab opened
    }
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    void loadPolicy();
  }, [loadPolicy]);

  const handleSavePolicy = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!policy || savingPolicy) return;
    setSavingPolicy(true);
    try {
      const res = await returnExchangeApi.updateAdminPolicy({
        isPublished: policy.isPublished,
        returnWindowDays: policy.returnWindowDays,
        exchangeWindowDays: policy.exchangeWindowDays,
        conditionRequirements: policy.conditionRequirements,
        refundRules: policy.refundRules,
        exchangeRules: policy.exchangeRules,
        codRefundRules: policy.codRefundRules,
        returnWarehouse: policy.returnWarehouse,
        defaultPackage: policy.defaultPackage,
      });
      setPolicy(res.policy);
      showToast("Return & Exchange policy saved.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not save policy.", "error");
    } finally {
      setSavingPolicy(false);
    }
  };

  return (
    <section aria-labelledby="admin-re-title">
      <header className="ic-page-head">
        <div>
          <h1 id="admin-re-title" className="ic-page-title">
            Returns &amp; Exchanges
          </h1>
          <p className="ic-card-subtitle">
            Manage customer return/exchange requests, Shiprocket reverse pickups, inspections, and Razorpay refunds.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <Button
            variant={tab === "requests" ? "primary" : "secondary"}
            size="sm"
            onClick={() => setTab("requests")}
          >
            Requests
          </Button>
          <Button
            variant={tab === "policy" ? "primary" : "secondary"}
            size="sm"
            onClick={() => setTab("policy")}
          >
            Policy &amp; Warehouse Settings
          </Button>
        </div>
      </header>

      {tab === "requests" ? (
        <>
          {stats ? (
            <div className="ic-admin-kpi-grid" style={{ marginBottom: "20px" }}>
              <div className="ic-admin-kpi-card"><span>Total</span><strong>{stats.total}</strong></div>
              <div className="ic-admin-kpi-card"><span>Pending Review</span><strong>{stats.pendingReview}</strong></div>
              <div className="ic-admin-kpi-card"><span>Approved</span><strong>{stats.approved}</strong></div>
              <div className="ic-admin-kpi-card"><span>Pickup Pending</span><strong>{stats.reversePickupPending}</strong></div>
              <div className="ic-admin-kpi-card"><span>Received</span><strong>{stats.itemsReceived}</strong></div>
              <div className="ic-admin-kpi-card"><span>Refund Pending</span><strong>{stats.refundPending}</strong></div>
              <div className="ic-admin-kpi-card"><span>Exchange Pending</span><strong>{stats.exchangePending}</strong></div>
              <div className="ic-admin-kpi-card"><span>Completed</span><strong>{stats.completed}</strong></div>
            </div>
          ) : null}

          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "16px" }}>
            <input
              type="search"
              aria-label="Search return and exchange requests"
              className="ic-input"
              style={{ maxWidth: "240px" }}
              placeholder="Search by request ID, AWB, or item"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select aria-label="Filter by request type" className="ic-input" style={{ maxWidth: "160px" }} value={requestType} onChange={(e) => setRequestType(e.target.value)}>
              <option value="">All Types</option>
              <option value="RETURN">RETURN</option>
              <option value="EXCHANGE">EXCHANGE</option>
            </select>
            <select aria-label="Filter by internal status" className="ic-input" style={{ maxWidth: "200px" }} value={internalStatus} onChange={(e) => setInternalStatus(e.target.value)}>
              <option value="">All Internal Statuses</option>
              <option value="REQUESTED">REQUESTED</option>
              <option value="UNDER_REVIEW">UNDER_REVIEW</option>
              <option value="APPROVED">APPROVED</option>
              <option value="REVERSE_PICKUP_BOOKED">REVERSE_PICKUP_BOOKED</option>
              <option value="RECEIVED_AT_WAREHOUSE">RECEIVED_AT_WAREHOUSE</option>
              <option value="QUALITY_CHECK">QUALITY_CHECK</option>
              <option value="REFUND_PENDING">REFUND_PENDING</option>
              <option value="REFUND_INITIATED">REFUND_INITIATED</option>
              <option value="REFUNDED">REFUNDED</option>
              <option value="EXCHANGE_APPROVED">EXCHANGE_APPROVED</option>
              <option value="EXCHANGE_SHIPPED">EXCHANGE_SHIPPED</option>
              <option value="COMPLETED">COMPLETED</option>
            </select>
            <select aria-label="Filter by shipment status" className="ic-input" style={{ maxWidth: "180px" }} value={shipmentStatus} onChange={(e) => setShipmentStatus(e.target.value)}>
              <option value="">All Shipment Statuses</option>
              <option value="NOT_STARTED">NOT_STARTED</option>
              <option value="PENDING_RETRY">PENDING_RETRY</option>
              <option value="FAILED">FAILED</option>
              <option value="BOOKED">BOOKED</option>
              <option value="IN_TRANSIT">IN_TRANSIT</option>
              <option value="DELIVERED">DELIVERED</option>
            </select>
          </div>

          {loading ? (
            <Skeleton variant="card" count={3} />
          ) : error ? (
            <ErrorState title="Could not load requests" message={error} onRetry={() => void loadRequests()} />
          ) : items.length === 0 ? (
            <EmptyState
              title="No Return or Exchange Requests"
              description="Customer return and exchange submissions will appear here."
            />
          ) : (
            <div className="ic-table-wrap">
              <table className="ic-table">
                <thead>
                  <tr>
                    <th>Request ID</th>
                    <th>Customer</th>
                    <th>Order</th>
                    <th>Product</th>
                    <th>Type</th>
                    <th>Date</th>
                    <th>Internal Status</th>
                    <th>Shipment</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((r) => {
                    const cust = typeof r.customer === "object" ? r.customer : null;
                    const ord = typeof r.originalOrder === "object" ? r.originalOrder : null;
                    return (
                      <tr key={r._id}>
                        <td><strong>{r.requestId}</strong></td>
                        <td>{cust?.name || cust?.email || "Customer"}</td>
                        <td>{ord?.orderNumber || "—"}</td>
                        <td>{r.items[0]?.name || "—"}</td>
                        <td><Badge variant="neutral">{r.requestType}</Badge></td>
                        <td>{new Date(r.requestedAt).toLocaleDateString("en-IN")}</td>
                        <td><Badge variant="primary">{r.internalStatus}</Badge></td>
                        <td>{r.shipmentStatus}</td>
                        <td>
                          <Link to={`/admin/return-exchange/${r._id}`} className="ic-link">
                            Manage
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : policy ? (
        <form onSubmit={(e) => void handleSavePolicy(e)} style={{ display: "grid", gap: "16px", maxWidth: "780px" }}>
          <label style={{ display: "flex", gap: "10px", alignItems: "center" }}>
            <input
              type="checkbox"
              checked={policy.isPublished}
              onChange={(e) => setPolicy({ ...policy, isPublished: e.target.checked })}
            />
            <strong>Publish Return &amp; Exchange Policy on Storefront</strong>
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
            <label className="ic-label">
              Return Window (Days)
              <input
                type="number"
                className="ic-input"
                value={policy.returnWindowDays ?? ""}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    returnWindowDays: e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              />
            </label>
            <label className="ic-label">
              Exchange Window (Days)
              <input
                type="number"
                className="ic-input"
                value={policy.exchangeWindowDays ?? ""}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    exchangeWindowDays: e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              />
            </label>
          </div>

          <label className="ic-label">
            Condition Requirements
            <textarea
              className="ic-input"
              rows={3}
              value={policy.conditionRequirements}
              onChange={(e) => setPolicy({ ...policy, conditionRequirements: e.target.value })}
            />
          </label>

          <label className="ic-label">
            Refund Rules
            <textarea
              className="ic-input"
              rows={3}
              value={policy.refundRules}
              onChange={(e) => setPolicy({ ...policy, refundRules: e.target.value })}
            />
          </label>

          <label className="ic-label">
            Exchange Rules
            <textarea
              className="ic-input"
              rows={3}
              value={policy.exchangeRules}
              onChange={(e) => setPolicy({ ...policy, exchangeRules: e.target.value })}
            />
          </label>

          <h2 style={{ margin: "8px 0 0" }}>Return Warehouse Address (Shiprocket Reverse Destination)</h2>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
            <input
              aria-label="Warehouse or contact name"
              className="ic-input"
              placeholder="Enter warehouse or contact name"
              value={policy.returnWarehouse.name}
              onChange={(e) =>
                setPolicy({
                  ...policy,
                  returnWarehouse: { ...policy.returnWarehouse, name: e.target.value },
                })
              }
            />
            <input
              aria-label="Warehouse mobile number"
              className="ic-input"
              placeholder="Enter 10-digit mobile number"
              value={policy.returnWarehouse.phone}
              onChange={(e) =>
                setPolicy({
                  ...policy,
                  returnWarehouse: { ...policy.returnWarehouse, phone: e.target.value },
                })
              }
            />
            <input
              aria-label="Warehouse street address"
              className="ic-input"
              placeholder="Enter warehouse street address"
              value={policy.returnWarehouse.addressLine1}
              onChange={(e) =>
                setPolicy({
                  ...policy,
                  returnWarehouse: { ...policy.returnWarehouse, addressLine1: e.target.value },
                })
              }
            />
            <input
              aria-label="Warehouse city"
              className="ic-input"
              placeholder="Enter city"
              value={policy.returnWarehouse.city}
              onChange={(e) =>
                setPolicy({
                  ...policy,
                  returnWarehouse: { ...policy.returnWarehouse, city: e.target.value },
                })
              }
            />
            <input
              aria-label="Warehouse state"
              className="ic-input"
              placeholder="Enter state"
              value={policy.returnWarehouse.state}
              onChange={(e) =>
                setPolicy({
                  ...policy,
                  returnWarehouse: { ...policy.returnWarehouse, state: e.target.value },
                })
              }
            />
            <input
              aria-label="Warehouse 6-digit PIN code"
              className="ic-input"
              placeholder="Enter 6-digit PIN code"
              value={policy.returnWarehouse.pincode}
              onChange={(e) =>
                setPolicy({
                  ...policy,
                  returnWarehouse: { ...policy.returnWarehouse, pincode: e.target.value },
                })
              }
            />
          </div>

          <Button type="submit" variant="primary" loading={savingPolicy}>
            Save Policy Settings
          </Button>
        </form>
      ) : (
        <Skeleton variant="card" count={2} />
      )}
    </section>
  );
}
