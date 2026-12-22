import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent, type ReactElement } from "react";
import { Link } from "react-router-dom";
import { useAppSelector } from "../../../app/hooks";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Skeleton } from "../../shared/components/Skeleton";
import { useDocumentTitle } from "../../shared/hooks/useDocumentTitle";
import { useToast } from "../../shared/state/toastContext";
import { formatInr, formatQuantityWithUnit } from "../../shared/utils/formatCurrency";
import { returnExchangeApi } from "../services/returnExchange.service";
import type {
  EligibleOrder,
  PublicReturnExchangePolicy,
  ReturnExchangeRequestRecord,
  ReturnExchangeType,
} from "../types/returnExchange.types";

const RETURN_REASONS = [
  "Damaged or torn fabric",
  "Incorrect fabric or colourway received",
  "Manufacturing or weaving defect",
  "Quality did not match expectation",
  "Incorrect cut length / quantity",
  "Other",
] as const;

export function ReturnExchangePage(): ReactElement {
  const { user } = useAppSelector((state) => state.auth);
  const { showToast } = useToast();

  useDocumentTitle(
    "Returns & Exchanges — Ishani Collection",
    "Review return and exchange eligibility, submit a request, or track an existing pickup and refund."
  );

  const [tab, setTab] = useState<"policy" | "request" | "track">("policy");
  const [policy, setPolicy] = useState<PublicReturnExchangePolicy | null>(null);
  const [loadingPolicy, setLoadingPolicy] = useState(true);
  const [policyError, setPolicyError] = useState<string | null>(null);

  const [eligibleOrders, setEligibleOrders] = useState<EligibleOrder[]>([]);
  const [requests, setRequests] = useState<ReturnExchangeRequestRecord[]>([]);
  const [loadingPortal, setLoadingPortal] = useState(false);

  // Request Builder State
  const [selectedOrderId, setSelectedOrderId] = useState("");
  const [selectedItemKey, setSelectedItemKey] = useState("");
  const [requestType, setRequestType] = useState<ReturnExchangeType>("RETURN");
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState<string>(RETURN_REASONS[0]);
  const [description, setDescription] = useState("");
  const [exchangeVariantId, setExchangeVariantId] = useState("");
  const [uploadedImages, setUploadedImages] = useState<Array<{ url: string; publicId: string }>>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStatusText, setUploadStatusText] = useState("");
  const [failedPhotos, setFailedPhotos] = useState<Array<{ file: File; error: string }>>([]);
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [confirmCancelRequest, setConfirmCancelRequest] =
    useState<ReturnExchangeRequestRecord | null>(null);
  const [createdRequest, setCreatedRequest] = useState<ReturnExchangeRequestRecord | null>(null);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  const loadPolicy = useCallback(async () => {
    setLoadingPolicy(true);
    setPolicyError(null);
    try {
      const res = await returnExchangeApi.getPublicPolicy();
      setPolicy(res.policy);
    } catch (err) {
      setPolicyError(err instanceof ApiError ? err.message : "Could not load return policy.");
    } finally {
      setLoadingPolicy(false);
    }
  }, []);

  const loadCustomerPortal = useCallback(async () => {
    if (!user) return;
    setLoadingPortal(true);
    try {
      const [eligRes, reqRes] = await Promise.all([
        returnExchangeApi.getEligibleOrders(),
        returnExchangeApi.listCustomerRequests(),
      ]);
      setEligibleOrders(eligRes.orders);
      setRequests(reqRes.requests);
      if (eligRes.orders.length > 0 && !selectedOrderId) {
        setSelectedOrderId(eligRes.orders[0].orderId);
      }
    } catch {
      // Errors handled gracefully in UI
    } finally {
      setLoadingPortal(false);
    }
  }, [user, selectedOrderId]);

  useEffect(() => {
    void loadPolicy();
  }, [loadPolicy]);

  useEffect(() => {
    void loadCustomerPortal();
  }, [loadCustomerPortal]);

  const activeOrder = eligibleOrders.find((o) => o.orderId === selectedOrderId) ?? null;
  const activeItem =
    activeOrder?.items.find((i) => `${i.productId}:${i.variantId}` === selectedItemKey) ??
    activeOrder?.items[0] ??
    null;

  useEffect(() => {
    if (activeItem) {
      setSelectedItemKey(`${activeItem.productId}:${activeItem.variantId}`);
      setQuantity(Math.min(1, activeItem.remainingQuantity || 1));
      if (activeItem.availableExchangeVariants.length > 0) {
        setExchangeVariantId(activeItem.availableExchangeVariants[0].variantId);
      } else {
        setExchangeVariantId("");
      }
    }
  }, [activeOrder?.orderId]); // eslint-disable-line react-hooks/exhaustive-deps

  const uploadPhotoBatch = async (files: File[]): Promise<void> => {
    if (files.length === 0) return;
    setUploading(true);
    setUploadProgress(0);
    const failures: Array<{ file: File; error: string }> = [];
    let successCount = 0;

    for (let idx = 0; idx < files.length; idx++) {
      const file = files[idx];
      setUploadStatusText(`Uploading ${idx + 1} of ${files.length}: ${file.name}`);
      try {
        const res = await returnExchangeApi.uploadEvidenceImages([file], (pct) => {
          const overall = Math.round(((idx + pct / 100) / files.length) * 100);
          setUploadProgress(overall);
        });
        if (res.images.length > 0) {
          setUploadedImages((prev) => [...prev, ...res.images]);
          successCount += res.images.length;
        }
      } catch (err) {
        failures.push({
          file,
          error: err instanceof ApiError ? err.message : "Upload failed.",
        });
      }
    }

    setFailedPhotos(failures);
    setUploading(false);
    setUploadProgress(0);
    setUploadStatusText("");

    if (failures.length === 0) {
      showToast(`Uploaded ${successCount} photograph(s).`, "success");
    } else if (successCount > 0) {
      showToast(
        `${successCount} uploaded; ${failures.length} failed. You can retry the failed file(s).`,
        "error"
      );
    } else {
      showToast("Photograph upload failed. Please retry.", "error");
    }
  };

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    if (uploadedImages.length + files.length > 5) {
      showToast("You can attach up to 5 photographs per request.", "error");
      return;
    }
    await uploadPhotoBatch(files);
  };

  const handleSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!activeOrder || !activeItem || submitting) return;
    setSubmitting(true);
    try {
      const res = await returnExchangeApi.createRequest({
        orderId: activeOrder.orderId,
        requestType,
        items: [
          {
            productId: activeItem.productId,
            variantId: activeItem.variantId,
            quantity,
          },
        ],
        reason,
        description,
        images: uploadedImages,
        ...(requestType === "EXCHANGE" && exchangeVariantId ? { exchangeVariantId } : {}),
        idempotencyKey: `${activeOrder.orderId}-${activeItem.variantId}-${Date.now()}`,
      });
      setCreatedRequest(res.request);
      showToast(`Request ${res.request.requestId} submitted.`, "success");
      await loadCustomerPortal();
      setTab("track");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not submit request.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (id: string): Promise<void> => {
    if (cancellingId) return;
    setCancellingId(id);
    try {
      await returnExchangeApi.cancelCustomerRequest(id);
      setConfirmCancelRequest(null);
      showToast("Request cancelled.", "info");
      await loadCustomerPortal();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not cancel request.", "error");
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <section className="ic-cms-page" aria-labelledby="re-page-title">
      <header className="ic-shop-editorial-head">
        <div>
          <nav aria-label="Breadcrumb" className="ic-pdp-breadcrumb">
            <Link to="/">Home</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">Returns &amp; Exchanges</span>
          </nav>
          <h1 id="re-page-title" className="ic-shop-editorial-title">
            Returns &amp; Exchanges
          </h1>
          <p className="ic-shop-editorial-count">
            Guided return pickups, quality inspection, refunds, and replacement exchanges.
          </p>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <Button
            variant={tab === "policy" ? "primary" : "secondary"}
            size="sm"
            onClick={() => setTab("policy")}
          >
            Policy &amp; Eligibility
          </Button>
          <Button
            variant={tab === "request" ? "primary" : "secondary"}
            size="sm"
            onClick={() => setTab("request")}
          >
            Request Return / Exchange
          </Button>
          <Button
            variant={tab === "track" ? "primary" : "secondary"}
            size="sm"
            onClick={() => setTab("track")}
          >
            Track Existing Request {requests.length > 0 ? `(${requests.length})` : ""}
          </Button>
        </div>
      </header>

      {tab === "policy" ? (
        loadingPolicy ? (
          <Skeleton variant="card" count={3} />
        ) : policyError ? (
          <ErrorState title="Unable to load policy" message={policyError} onRetry={() => void loadPolicy()} />
        ) : !policy?.isPublished ? (
          <div className="ic-cms-highlight">
            <h2 className="ic-cms-h2">Policy Pending Publication</h2>
            <p className="ic-cms-prose">
              Our Return &amp; Exchange policy terms are currently awaiting final review.
              No unapproved return windows or refund commitments are displayed until published.
            </p>
            <div style={{ marginTop: "16px", display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <Button variant="primary" size="sm" onClick={() => setTab("track")}>
                Track Existing Request
              </Button>
              <Button variant="secondary" size="sm" to="/contact">
                Contact Support
              </Button>
            </div>
          </div>
        ) : (
          <div className="ic-cms-sections">
            <div className="ic-cms-highlight">
              <h2 className="ic-cms-h2">Eligibility Summary</h2>
              <p className="ic-cms-prose">
                {policy.returnWindowDays !== null
                  ? `Return window: ${policy.returnWindowDays} days from delivery. `
                  : ""}
                {policy.exchangeWindowDays !== null
                  ? `Exchange window: ${policy.exchangeWindowDays} days from delivery.`
                  : ""}
              </p>
            </div>

            {policy.conditionRequirements ? (
              <section className="ic-cms-block">
                <h2 className="ic-cms-h2">Return &amp; Exchange Eligibility</h2>
                <p className="ic-cms-prose">{policy.conditionRequirements}</p>
              </section>
            ) : null}

            {policy.refundRules ? (
              <section className="ic-cms-block">
                <h2 className="ic-cms-h2">Refund Process</h2>
                <p className="ic-cms-prose">{policy.refundRules}</p>
                {policy.codRefundRules ? (
                  <p className="ic-cms-prose">{policy.codRefundRules}</p>
                ) : null}
              </section>
            ) : null}

            {policy.exchangeRules ? (
              <section className="ic-cms-block">
                <h2 className="ic-cms-h2">Exchange Process</h2>
                <p className="ic-cms-prose">{policy.exchangeRules}</p>
              </section>
            ) : null}

            {policy.policySections.map((sec) => (
              <section key={sec.key} className="ic-cms-block">
                <h2 className="ic-cms-h2">{sec.title}</h2>
                <p className="ic-cms-prose">{sec.body}</p>
              </section>
            ))}

            {policy.faqs.length > 0 ? (
              <section className="ic-cms-block">
                <h2 className="ic-cms-h2">Return &amp; Exchange FAQs</h2>
                <div className="ic-faq-list">
                  {policy.faqs.map((faq, idx) => {
                    const isOpen = openFaqIdx === idx;
                    return (
                      <div key={faq.question} className="ic-faq-item">
                        <button
                          type="button"
                          className="ic-faq-trigger"
                          aria-expanded={isOpen}
                          onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                        >
                          <span className="ic-faq-q">{faq.question}</span>
                          <span aria-hidden="true">{isOpen ? "−" : "+"}</span>
                        </button>
                        {isOpen ? (
                          <div className="ic-faq-panel">
                            <p className="ic-cms-prose">{faq.answer}</p>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}

            <div style={{ display: "flex", gap: "12px", paddingTop: "8px", flexWrap: "wrap" }}>
              <Button variant="primary" onClick={() => setTab("request")}>
                Request Return / Exchange
              </Button>
              <Button variant="secondary" onClick={() => setTab("track")}>
                Track Existing Request
              </Button>
            </div>
          </div>
        )
      ) : !user ? (
        <EmptyState
          title="Sign in to manage Returns & Exchanges"
          description="Please sign in with your customer account to view delivered orders, submit a return or exchange request, or track pickups."
          actionLabel="Sign In"
          actionTo="/login"
        />
      ) : tab === "request" ? (
        loadingPortal ? (
          <Skeleton variant="card" count={2} />
        ) : !policy?.isPublished ? (
          <EmptyState
            title="Requests Not Open Yet"
            description="Return & Exchange submissions are enabled once store policy terms are published."
            actionLabel="Contact Support"
            actionTo="/contact"
          />
        ) : eligibleOrders.length === 0 ? (
          <EmptyState
            title="No Delivered Orders Found"
            description="Only delivered orders within the active policy window are eligible for return or exchange."
            actionLabel="View My Orders"
            actionTo="/account/orders"
          />
        ) : (
          <form className="ic-contact-form" onSubmit={(e) => void handleSubmit(e)}>
            <div className="ic-cms-block">
              <h2 className="ic-cms-h2">1. Select Delivered Order &amp; Item</h2>
              <div style={{ display: "grid", gap: "14px", maxWidth: "680px" }}>
                <label className="ic-label">
                  Delivered Order
                  <select
                    className="ic-input"
                    value={selectedOrderId}
                    onChange={(e) => setSelectedOrderId(e.target.value)}
                  >
                    {eligibleOrders.map((o) => (
                      <option key={o.orderId} value={o.orderId}>
                        {o.orderNumber} — {formatInr(o.totalPaise / 100)} (Delivered{" "}
                        {new Date(o.deliveredAt).toLocaleDateString("en-IN")})
                      </option>
                    ))}
                  </select>
                </label>

                {activeOrder ? (
                  <div style={{ display: "grid", gap: "10px" }}>
                    {activeOrder.items.map((item) => {
                      const key = `${item.productId}:${item.variantId}`;
                      const checked = selectedItemKey === key;
                      return (
                        <label
                          key={key}
                          style={{
                            display: "flex",
                            gap: "12px",
                            alignItems: "center",
                            padding: "12px",
                            border: `1px solid ${checked ? "var(--color-primary)" : "var(--color-border)"}`,
                            background: "var(--color-surface)",
                            cursor: "pointer",
                          }}
                        >
                          <input
                            type="radio"
                            name="re-item"
                            checked={checked}
                            onChange={() => {
                              setSelectedItemKey(key);
                              setQuantity(Math.min(1, item.remainingQuantity || 1));
                            }}
                          />
                          <div style={{ flex: 1 }}>
                            <strong>{item.name}</strong>
                            <p className="ic-helper" style={{ margin: "2px 0 0" }}>
                              {item.colour} · Remaining eligible:{" "}
                              {formatQuantityWithUnit(item.remainingQuantity, item.unit === "metre" ? "m" : "pc")}
                            </p>
                          </div>
                          <span>{formatInr(item.unitPricePaise / 100)}</span>
                        </label>
                      );
                    })}
                  </div>
                ) : null}

                {activeItem ? (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                    <label className="ic-label">
                      Request Type
                      <select
                        className="ic-input"
                        value={requestType}
                        onChange={(e) => setRequestType(e.target.value as ReturnExchangeType)}
                      >
                        <option value="RETURN" disabled={!activeItem.eligibleForReturn}>
                          Return {activeItem.eligibleForReturn ? "" : "(Ineligible)"}
                        </option>
                        <option value="EXCHANGE" disabled={!activeItem.eligibleForExchange}>
                          Exchange {activeItem.eligibleForExchange ? "" : "(Ineligible)"}
                        </option>
                      </select>
                    </label>

                    <label className="ic-label">
                      Quantity ({activeItem.unit})
                      <input
                        type="number"
                        className="ic-input"
                        min={activeItem.unit === "metre" ? 0.5 : 1}
                        max={activeItem.remainingQuantity}
                        step={activeItem.unit === "metre" ? 0.5 : 1}
                        value={quantity}
                        onChange={(e) => setQuantity(Number(e.target.value))}
                      />
                    </label>
                  </div>
                ) : null}

                {requestType === "EXCHANGE" && activeItem ? (
                  <label className="ic-label">
                    Replacement Variant
                    <select
                      className="ic-input"
                      value={exchangeVariantId}
                      onChange={(e) => setExchangeVariantId(e.target.value)}
                    >
                      {activeItem.availableExchangeVariants.map((v) => (
                        <option key={v.variantId} value={v.variantId}>
                          {v.colourName} ({v.stockQty} available)
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}

                <label className="ic-label">
                  Reason
                  <select
                    className="ic-input"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  >
                    {RETURN_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="ic-label">
                  Explanation
                  <textarea
                    className="ic-input"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe the issue or replacement details"
                  />
                </label>

                <div>
                  <label className="ic-label" htmlFor="re-photo-upload">
                    Supporting Photographs (up to 5)
                  </label>
                  <input
                    id="re-photo-upload"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    disabled={uploading}
                    onChange={(e) => void handlePhotoUpload(e)}
                  />
                  {uploading ? (
                    <div className="ic-admin-upload-progress" aria-live="polite" style={{ marginTop: "8px" }}>
                      <div className="ic-admin-upload-progress-head">
                        <span>{uploadStatusText || "Uploading photographs..."}</span>
                        <span>{uploadProgress}%</span>
                      </div>
                      <div className="ic-admin-upload-progress-track">
                        <div
                          className="ic-admin-upload-progress-fill"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                    </div>
                  ) : null}
                  {failedPhotos.length > 0 ? (
                    <div className="ic-alert ic-alert-error" role="alert" style={{ marginTop: "8px" }}>
                      <p style={{ margin: "0 0 6px" }}>
                        {failedPhotos.length} photograph(s) failed:{" "}
                        {failedPhotos.map((f) => `${f.file.name} (${f.error})`).join(", ")}
                      </p>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={uploading}
                        onClick={() => void uploadPhotoBatch(failedPhotos.map((f) => f.file))}
                      >
                        Retry Failed ({failedPhotos.length})
                      </Button>
                    </div>
                  ) : null}
                  {uploadedImages.length > 0 ? (
                    <div style={{ display: "flex", gap: "8px", marginTop: "8px", flexWrap: "wrap" }}>
                      {uploadedImages.map((img) => (
                        <img
                          key={img.url}
                          src={img.url}
                          alt="Uploaded evidence"
                          style={{ width: "68px", height: "68px", objectFit: "cover", border: "1px solid var(--color-border)" }}
                        />
                      ))}
                    </div>
                  ) : null}
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  loading={submitting}
                  disabled={
                    submitting ||
                    !activeItem ||
                    (requestType === "RETURN" ? !activeItem.eligibleForReturn : !activeItem.eligibleForExchange)
                  }
                >
                  Submit {requestType === "RETURN" ? "Return" : "Exchange"} Request
                </Button>
              </div>
            </div>
          </form>
        )
      ) : loadingPortal ? (
        <Skeleton variant="card" count={2} />
      ) : requests.length === 0 ? (
        <EmptyState
          title="No Return or Exchange Requests Yet"
          description="Your submitted return and exchange requests, pickup AWBs, and refund updates will appear here."
          actionLabel="Submit a Request"
          onAction={() => setTab("request")}
        />
      ) : (
        <div style={{ display: "grid", gap: "16px" }}>
          {createdRequest ? (
            <div className="ic-alert ic-alert-success" role="status">
              Request <strong>{createdRequest.requestId}</strong> created successfully.
            </div>
          ) : null}
          {requests.map((reqItem) => {
            const ord =
              typeof reqItem.originalOrder === "object" ? reqItem.originalOrder : null;
            return (
              <article
                key={reqItem._id}
                style={{
                  background: "var(--color-surface)",
                  border: "1px solid var(--color-border)",
                  padding: "20px",
                  display: "grid",
                  gap: "12px",
                }}
              >
                <div className="ic-row-between" style={{ flexWrap: "wrap", gap: "8px" }}>
                  <div>
                    <strong style={{ fontFamily: "var(--font-serif)", fontSize: "1.25rem" }}>
                      {reqItem.requestId}
                    </strong>
                    <p className="ic-helper" style={{ margin: "2px 0 0" }}>
                      {reqItem.requestType} · Order {ord?.orderNumber || "—"} · Submitted{" "}
                      {new Date(reqItem.requestedAt).toLocaleDateString("en-IN")}
                    </p>
                  </div>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <Badge variant="primary">{reqItem.internalStatus}</Badge>
                    <Badge variant="neutral">Shipment: {reqItem.shipmentStatus}</Badge>
                    {reqItem.requestType === "RETURN" ? (
                      <Badge variant="neutral">Refund: {reqItem.refundStatus}</Badge>
                    ) : null}
                  </div>
                </div>

                <div>
                  {reqItem.items.map((it) => (
                    <p key={`${it.productId}-${it.variantId}`} style={{ margin: "2px 0", fontSize: "0.9rem" }}>
                      {it.name} ({it.colour}) × {it.quantity} {it.unit}
                    </p>
                  ))}
                  <p className="ic-helper" style={{ margin: "6px 0 0" }}>
                    Reason: {reqItem.reason}
                  </p>
                </div>

                {reqItem.returnAwb ? (
                  <p className="ic-helper" style={{ margin: 0 }}>
                    Reverse AWB: <strong>{reqItem.returnAwb}</strong> ({reqItem.returnCourier}){" "}
                    {reqItem.returnTrackingUrl ? (
                      <a href={reqItem.returnTrackingUrl} target="_blank" rel="noreferrer" className="ic-link">
                        Track Pickup
                      </a>
                    ) : null}
                  </p>
                ) : null}

                {reqItem.exchangeAwb ? (
                  <p className="ic-helper" style={{ margin: 0 }}>
                    Exchange Replacement AWB: <strong>{reqItem.exchangeAwb}</strong> ({reqItem.exchangeCourier}){" "}
                    {reqItem.exchangeTrackingUrl ? (
                      <a href={reqItem.exchangeTrackingUrl} target="_blank" rel="noreferrer" className="ic-link">
                        Track Replacement
                      </a>
                    ) : null}
                  </p>
                ) : null}

                {["REQUESTED", "UNDER_REVIEW", "APPROVED", "REVERSE_PICKUP_PENDING"].includes(
                  reqItem.internalStatus
                ) ? (
                  <div>
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={cancellingId === reqItem._id}
                      disabled={Boolean(cancellingId)}
                      onClick={() => setConfirmCancelRequest(reqItem)}
                    >
                      {cancellingId === reqItem._id ? "Cancelling..." : "Cancel Request"}
                    </Button>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmCancelRequest)}
        title="Cancel Return / Exchange Request"
        description={
          confirmCancelRequest
            ? `Are you sure you want to cancel request ${confirmCancelRequest.requestId}? This action cannot be undone.`
            : ""
        }
        confirmLabel={cancellingId ? "Cancelling..." : "Cancel Request"}
        cancelLabel="Keep Request"
        onConfirm={() => {
          if (confirmCancelRequest) {
            void handleCancel(confirmCancelRequest._id);
          }
        }}
        onClose={() => {
          if (!cancellingId) {
            setConfirmCancelRequest(null);
          }
        }}
      />
    </section>
  );
}
