import { useCallback, useEffect, useState, type ReactElement } from "react";
import { useParams } from "react-router-dom";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { ErrorState } from "../../shared/components/ErrorState";
import { Skeleton } from "../../shared/components/Skeleton";
import { formatPaiseToInr } from "../../shared/utils/formatCurrency";
import { adminService } from "../services/admin.service";
import type {
  AdminSaleCampaign,
  SaleCampaignAffectedProduct,
} from "../types/admin.types";

export function AdminSaleCampaignDetailPage(): ReactElement {
  const { id } = useParams<{ id: string }>();
  const [campaign, setCampaign] = useState<AdminSaleCampaign | null>(null);
  const [affected, setAffected] = useState<SaleCampaignAffectedProduct[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = useCallback(async (): Promise<void> => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [campRes, prodRes] = await Promise.all([
        adminService.getSaleCampaign(id),
        adminService.getSaleCampaignProducts(id),
      ]);
      setCampaign(campRes.campaign);
      setAffected(prodRes.items);
      setTotalCount(prodRes.totalCount);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load campaign details.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  if (loading) return <Skeleton variant="detail" />;
  if (error || !campaign) {
    return (
      <ErrorState
        title="Could not load campaign"
        message={error ?? "Campaign not found"}
        onRetry={() => void loadDetail()}
      />
    );
  }

  return (
    <section aria-labelledby="campaign-detail-title" className="ic-admin-stack">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Sale Campaign</p>
          <h1 id="campaign-detail-title" className="ic-page-title">
            {campaign.name}
          </h1>
          {campaign.description ? (
            <p className="ic-card-subtitle">{campaign.description}</p>
          ) : null}
        </div>
        <div style={{ display: "flex", gap: "var(--space-2)" }}>
          <Button variant="secondary" size="sm" to={`/admin/sale-campaigns/${campaign._id}/edit`}>
            Edit Campaign
          </Button>
          <Button variant="secondary" size="sm" to="/admin/sale-campaigns">
            &larr; Back
          </Button>
        </div>
      </header>

      <div className="ic-card ic-admin-stack">
        <div style={{ display: "flex", gap: "var(--space-3)", flexWrap: "wrap", alignItems: "center" }}>
          <Badge variant={campaign.effectiveStatus === "active" ? "success" : "neutral"}>
            {campaign.effectiveStatus}
          </Badge>
          <span>
            Discount:{" "}
            <strong>
              {campaign.discountType === "percentage"
                ? `${campaign.discountValue}% OFF`
                : `${formatPaiseToInr(campaign.discountValue)} OFF`}
            </strong>
          </span>
          <span className="ic-helper">
            {new Date(campaign.startsAt).toLocaleString("en-IN")} →{" "}
            {new Date(campaign.endsAt).toLocaleString("en-IN")}
          </span>
        </div>
      </div>

      <div className="ic-card ic-admin-stack">
        <h2 className="ic-card-title">Affected Products ({totalCount})</h2>
        {affected.length === 0 ? (
          <p className="ic-helper">No active products currently targeted.</p>
        ) : (
          <div className="ic-admin-table-wrap">
            <table className="ic-admin-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>SKU</th>
                  <th>Original</th>
                  <th>Sale Price</th>
                  <th>Savings</th>
                </tr>
              </thead>
              <tbody>
                {affected.map((p) => (
                  <tr key={p._id}>
                    <td data-label="Product">{p.name}</td>
                    <td data-label="SKU">{p.sku}</td>
                    <td data-label="Original">{formatPaiseToInr(p.originalPricePaise)}</td>
                    <td data-label="Sale Price">
                      <strong>{formatPaiseToInr(p.salePricePaise)}</strong>
                    </td>
                    <td data-label="Savings">{p.savingsPercent}% OFF</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
