import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from "react";
import { useParams } from "react-router-dom";
import { returnExchangeApi } from "../../returnExchange/services/returnExchange.service";
import type { ReturnExchangeRequestRecord } from "../../returnExchange/types/returnExchange.types";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import { ErrorState } from "../../shared/components/ErrorState";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { formatInr } from "../../shared/utils/formatCurrency";

export function AdminReturnExchangeDetailPage(): ReactElement {
  const { id } = useParams<{ id: string }>();
  const { showToast } = useToast();

  const [reqDoc, setReqDoc] = useState<ReturnExchangeRequestRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [noteInput, setNoteInput] = useState("");
  const [inspectionNotes, setInspectionNotes] = useState("");
  const [confirmAction, setConfirmAction] = useState<
    null | "REJECT" | "FAIL_INSPECTION" | "MANUAL_COD_REFUND" | "RAZORPAY_REFUND"
  >(null);

  const loadDetail = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await returnExchangeApi.getAdminRequest(id);
      setReqDoc(res.request);
      setInspectionNotes(res.request.inspectionNotes || "");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load request.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const runAction = async (fn: () => Promise<unknown>, successMsg: string): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      showToast(successMsg, "success");
      await loadDetail();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Action failed.", "error");
      await loadDetail();
    } finally {
      setBusy(false);
    }
  };

  const handleAddNote = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!id || !noteInput.trim()) return;
    await runAction(() => returnExchangeApi.addAdminNote(id, noteInput.trim()), "Admin note added.");
    setNoteInput("");
  };

  if (loading) return <Skeleton variant="card" count={3} />;
  if (error || !reqDoc) {
    return (
      <ErrorState
        title="Could not load Return / Exchange request"
        message={error || "Request not found."}
        onRetry={() => void loadDetail()}
      />
    );
  }

  const cust = typeof reqDoc.customer === "object" ? reqDoc.customer : null;
  const ord = typeof reqDoc.originalOrder === "object" ? reqDoc.originalOrder : null;

  return (
    <section aria-labelledby="admin-re-detail-title" style={{ display: "grid", gap: "20px" }}>
      <header className="ic-page-head">
        <div>
          <h1 id="admin-re-detail-title" className="ic-page-title">
            {reqDoc.requestId}
          </h1>
          <p className="ic-card-subtitle">
            {reqDoc.requestType} · Order {ord?.orderNumber || "—"} · Customer:{" "}
            {cust?.name || cust?.email || "—"}
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <Badge variant="primary">{reqDoc.internalStatus}</Badge>
          <Badge variant="neutral">Shipment: {reqDoc.shipmentStatus}</Badge>
          {reqDoc.requestType === "RETURN" ? (
            <Badge variant="neutral">Refund: {reqDoc.refundStatus}</Badge>
          ) : null}
          <Button variant="secondary" size="sm" to="/admin/return-exchange">
            Back to List
          </Button>
        </div>
      </header>

      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 0.8fr", gap: "20px", alignItems: "start" }}>
        <div style={{ display: "grid", gap: "16px" }}>
          <div className="ic-admin-card" style={{ padding: "18px" }}>
            <h2 style={{ margin: "0 0 10px" }}>Items, Reason &amp; Evidence</h2>
            {reqDoc.items.map((item) => (
              <p key={`${item.productId}-${item.variantId}`} style={{ margin: "4px 0" }}>
                <strong>{item.name}</strong> ({item.colour}) × {item.quantity} {item.unit} —{" "}
                {formatInr(item.linePaise / 100)}
              </p>
            ))}
            {reqDoc.exchangeVariant ? (
              <p className="ic-helper">
                Requested Replacement: <strong>{reqDoc.exchangeVariant.colourName}</strong> (SKU:{" "}
                {reqDoc.exchangeVariant.sku || "—"})
              </p>
            ) : null}
            <p style={{ margin: "8px 0 0" }}>
              <strong>Reason:</strong> {reqDoc.reason}
            </p>
            {reqDoc.description ? <p className="ic-helper">{reqDoc.description}</p> : null}
            {reqDoc.images.length > 0 ? (
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "10px" }}>
                {reqDoc.images.map((img) => (
                  <a key={img.url} href={img.url} target="_blank" rel="noreferrer">
                    <img
                      src={img.url}
                      alt="Customer evidence"
                      style={{ width: "84px", height: "84px", objectFit: "cover", border: "1px solid var(--color-border)" }}
                    />
                  </a>
                ))}
              </div>
            ) : null}
          </div>

          <div className="ic-admin-card" style={{ padding: "18px" }}>
            <h2 style={{ margin: "0 0 10px" }}>Shiprocket Reverse &amp; Exchange Tracking</h2>
            <p className="ic-helper">
              Reverse Order ID: <strong>{reqDoc.shiprocketReturnOrderId || "—"}</strong> · AWB:{" "}
              <strong>{reqDoc.returnAwb || "—"}</strong> · Courier:{" "}
              <strong>{reqDoc.returnCourier || "—"}</strong>
            </p>
            {reqDoc.lastProviderError ? (
              <div className="ic-alert ic-alert-error" style={{ marginTop: "8px" }}>
                Provider Error (Retries: {reqDoc.retryCount}): {reqDoc.lastProviderError}
              </div>
            ) : null}
            {reqDoc.exchangeAwb ? (
              <p className="ic-helper" style={{ marginTop: "8px" }}>
                Exchange AWB: <strong>{reqDoc.exchangeAwb}</strong> ({reqDoc.exchangeCourier}) ·{" "}
                {reqDoc.exchangeShipmentStatus}
              </p>
            ) : null}
          </div>

          <div className="ic-admin-card" style={{ padding: "18px" }}>
            <h2 style={{ margin: "0 0 10px" }}>Status Timeline</h2>
            {reqDoc.statusHistory.map((h, i) => (
              <p key={`${h.status}-${i}`} style={{ margin: "4px 0", fontSize: "0.9rem" }}>
                <strong>{h.status}</strong> — {h.note} ({new Date(h.at).toLocaleString("en-IN")})
              </p>
            ))}
          </div>
        </div>

        <div style={{ display: "grid", gap: "16px" }}>
          <div className="ic-admin-card" style={{ padding: "18px", display: "grid", gap: "10px" }}>
            <h2 style={{ margin: 0 }}>Workflow Actions</h2>

            {["REQUESTED", "UNDER_REVIEW"].includes(reqDoc.internalStatus) ? (
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void runAction(
                      () => returnExchangeApi.updateAdminStatus(reqDoc._id, { status: "APPROVED" }),
                      "Request approved."
                    )
                  }
                >
                  Approve
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => setConfirmAction("REJECT")}
                >
                  Reject
                </Button>
              </div>
            ) : null}

            {["APPROVED", "REVERSE_PICKUP_PENDING"].includes(reqDoc.internalStatus) ||
            ["PENDING_RETRY", "FAILED"].includes(reqDoc.shipmentStatus) ? (
              <Button
                variant="primary"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void runAction(
                    () => returnExchangeApi.triggerReversePickup(reqDoc._id),
                    "Reverse pickup requested."
                  )
                }
              >
                {reqDoc.retryCount > 0 ? "Retry Shiprocket Reverse Pickup" : "Book Shiprocket Reverse Pickup"}
              </Button>
            ) : null}

            {["REVERSE_PICKUP_BOOKED", "PICKED_UP", "RETURN_IN_TRANSIT"].includes(reqDoc.internalStatus) ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void runAction(
                    () =>
                      returnExchangeApi.updateAdminStatus(reqDoc._id, {
                        status: "RECEIVED_AT_WAREHOUSE",
                      }),
                    "Marked received at warehouse."
                  )
                }
              >
                Mark Received at Warehouse
              </Button>
            ) : null}

            {reqDoc.internalStatus === "RECEIVED_AT_WAREHOUSE" ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void runAction(
                    () => returnExchangeApi.updateAdminStatus(reqDoc._id, { status: "QUALITY_CHECK" }),
                    "Moved to Quality Check."
                  )
                }
              >
                Start Quality Inspection
              </Button>
            ) : null}

            {reqDoc.internalStatus === "QUALITY_CHECK" ? (
              <div style={{ display: "grid", gap: "8px" }}>
                <textarea
                  aria-label="Quality inspection notes"
                  className="ic-input"
                  rows={2}
                  placeholder="Add quality inspection notes"
                  value={inspectionNotes}
                  onChange={(e) => setInspectionNotes(e.target.value)}
                />
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () =>
                          returnExchangeApi.updateAdminStatus(reqDoc._id, {
                            status:
                              reqDoc.requestType === "RETURN" ? "REFUND_PENDING" : "EXCHANGE_APPROVED",
                            inspectionStatus: "PASSED",
                            inspectionNotes,
                          }),
                        "Inspection passed."
                      )
                    }
                  >
                    Pass Inspection
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => setConfirmAction("FAIL_INSPECTION")}
                  >
                    Fail Inspection
                  </Button>
                </div>
              </div>
            ) : null}

            {reqDoc.requestType === "RETURN" && reqDoc.internalStatus === "REFUND_PENDING" ? (
              ord?.payment?.method === "cod" ? (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={busy}
                  onClick={() => setConfirmAction("MANUAL_COD_REFUND")}
                >
                  Mark Manual COD Refund Completed
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={busy}
                  onClick={() => setConfirmAction("RAZORPAY_REFUND")}
                >
                  Initiate Razorpay Refund ({formatInr(reqDoc.refundAmountPaise / 100)})
                </Button>
              )
            ) : null}

            {reqDoc.requestType === "EXCHANGE" &&
            ["EXCHANGE_APPROVED", "EXCHANGE_SHIPMENT_PENDING"].includes(reqDoc.internalStatus) ? (
              <Button
                variant="primary"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void runAction(
                    () => returnExchangeApi.triggerExchangeShipment(reqDoc._id),
                    "Exchange replacement shipment created."
                  )
                }
              >
                Dispatch Exchange Replacement (Shiprocket)
              </Button>
            ) : null}

            {["REFUNDED", "EXCHANGE_DELIVERED"].includes(reqDoc.internalStatus) ? (
              <Button
                variant="primary"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void runAction(
                    () => returnExchangeApi.updateAdminStatus(reqDoc._id, { status: "COMPLETED" }),
                    "Request marked COMPLETED."
                  )
                }
              >
                Mark Completed
              </Button>
            ) : null}
          </div>

          <form className="ic-admin-card" style={{ padding: "18px", display: "grid", gap: "10px" }} onSubmit={(e) => void handleAddNote(e)}>
            <h2 style={{ margin: 0 }}>Admin Notes</h2>
            {reqDoc.adminNotes.map((n, idx) => (
              <p key={idx} className="ic-helper" style={{ margin: 0 }}>
                {n.note} ({new Date(n.at).toLocaleString("en-IN")})
              </p>
            ))}
            <textarea
              aria-label="Internal admin note"
              className="ic-input"
              rows={2}
              placeholder="Add internal notes"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
            />
            <Button type="submit" variant="secondary" size="sm" disabled={busy || !noteInput.trim()}>
              Add Note
            </Button>
          </form>
        </div>
      </div>

      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction === "REJECT"
            ? "Reject Return / Exchange Request?"
            : confirmAction === "FAIL_INSPECTION"
              ? "Fail Quality Inspection?"
              : confirmAction === "MANUAL_COD_REFUND"
                ? "Confirm Manual COD Refund?"
                : "Initiate Razorpay Refund?"
        }
        description={
          confirmAction === "REJECT"
            ? `Reject request ${reqDoc.requestId} (${ord?.orderNumber ? `Order #${ord.orderNumber}` : "Return/Exchange"}). The customer will be notified and no reverse pickup or refund will be processed.`
            : confirmAction === "FAIL_INSPECTION"
              ? `Mark quality inspection as failed for request ${reqDoc.requestId} (${ord?.orderNumber ? `Order #${ord.orderNumber}` : "Return/Exchange"}). No refund or replacement shipment will be issued.`
              : confirmAction === "MANUAL_COD_REFUND"
                ? `Confirm that a manual COD refund of ${formatInr(reqDoc.refundAmountPaise / 100)} has been completed for request ${reqDoc.requestId} (${ord?.orderNumber ? `Order #${ord.orderNumber}` : "Return/Exchange"}). This marks the request as completed.`
                : `Initiate an online Razorpay refund of ${formatInr(reqDoc.refundAmountPaise / 100)} for request ${reqDoc.requestId} (${ord?.orderNumber ? `Order #${ord.orderNumber}` : "Return/Exchange"}). This triggers a real provider refund and cannot be undone.`
        }
        confirmLabel={
          busy
            ? "Processing..."
            : confirmAction === "REJECT"
              ? "Yes, Reject Request"
              : confirmAction === "FAIL_INSPECTION"
                ? "Yes, Fail Inspection"
                : confirmAction === "MANUAL_COD_REFUND"
                  ? "Confirm COD Refund"
                  : `Initiate Refund (${formatInr(reqDoc.refundAmountPaise / 100)})`
        }
        confirmDisabled={busy}
        confirmLoading={busy}
        onConfirm={() => {
          const action = confirmAction;
          if (!action || busy) return;
          if (action === "REJECT") {
            void runAction(
              () => returnExchangeApi.updateAdminStatus(reqDoc._id, { status: "REJECTED" }),
              "Request rejected."
            ).then(() => setConfirmAction(null));
          } else if (action === "FAIL_INSPECTION") {
            void runAction(
              () =>
                returnExchangeApi.updateAdminStatus(reqDoc._id, {
                  status: "INSPECTION_FAILED",
                  inspectionStatus: "FAILED",
                  inspectionNotes,
                }),
              "Inspection marked failed."
            ).then(() => setConfirmAction(null));
          } else if (action === "MANUAL_COD_REFUND") {
            void runAction(
              () =>
                returnExchangeApi.updateAdminStatus(reqDoc._id, {
                  status: "COMPLETED",
                  codRefundCompleted: true,
                  note: "Manual COD refund completed.",
                }),
              "Manual COD refund recorded."
            ).then(() => setConfirmAction(null));
          } else if (action === "RAZORPAY_REFUND") {
            void runAction(
              () => returnExchangeApi.triggerRefund(reqDoc._id),
              "Razorpay refund initiated."
            ).then(() => setConfirmAction(null));
          }
        }}
        onClose={() => {
          if (!busy) setConfirmAction(null);
        }}
      />
    </section>
  );
}
