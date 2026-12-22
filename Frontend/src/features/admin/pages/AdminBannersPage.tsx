import {
  useCallback,
  useEffect,
  useState,
  type ChangeEvent,
  type ReactElement,
} from "react";
import { ApiError } from "../../shared/api/apiClient";
import { invalidatePublicStoreCache } from "../../shared/api/publicStore.service";
import { AppIcon } from "../../shared/components/AppIcon";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { MediaImage } from "../../shared/components/MediaImage";
import { Select } from "../../shared/components/Select";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { adminService } from "../services/admin.service";
import type { AdminBanner, AdminStoredImage, BannerPlacement } from "../types/admin.types";

const toDateTimeInputValue = (iso?: string | null): string => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

type BannerStatusInfo = {
  label: "Scheduled" | "Active" | "Expired" | "Inactive";
  variant: "warning" | "success" | "error" | "neutral";
};

const getBannerStatus = (b: AdminBanner): BannerStatusInfo => {
  if (!b.isActive) return { label: "Inactive", variant: "neutral" };
  const now = Date.now();
  if (b.startsAt && new Date(b.startsAt).getTime() > now) {
    return { label: "Scheduled", variant: "warning" };
  }
  if (b.endsAt && new Date(b.endsAt).getTime() <= now) {
    return { label: "Expired", variant: "error" };
  }
  return { label: "Active", variant: "success" };
};

export function AdminBannersPage(): ReactElement {
  const { showToast } = useToast();

  const [banners, setBanners] = useState<AdminBanner[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminBanner | null>(null);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [link, setLink] = useState("");
  const [placement, setPlacement] = useState<BannerPlacement>("hero");
  const [sortOrder, setSortOrder] = useState("1");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [image, setImage] = useState<AdminStoredImage | null>(null);
  const [bannerToDelete, setBannerToDelete] = useState<AdminBanner | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [lastFile, setLastFile] = useState<File | null>(null);

  const [saving, setSaving] = useState(false);

  const loadMarketing = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const bannerRes = await adminService.getBanners();
      setBanners(bannerRes.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load banners.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMarketing();
  }, [loadMarketing]);

  const resetUploadState = (): void => {
    setUploading(false);
    setUploadProgress(0);
    setUploadError(null);
    setUploadSuccess(null);
    setLastFile(null);
  };

  const openCreate = (initialPlacement: BannerPlacement = "hero"): void => {
    setEditing(null);
    setTitle("");
    setSubtitle("");
    setLink("");
    setPlacement(initialPlacement);
    setSortOrder(String(banners.length + 1));
    setStartsAt("");
    setEndsAt("");
    setIsActive(true);
    setImage(null);
    resetUploadState();
    setModalOpen(true);
  };

  const openEdit = (banner: AdminBanner): void => {
    setEditing(banner);
    setTitle(banner.title);
    setSubtitle(banner.subtitle ?? "");
    setLink(banner.link ?? "");
    setPlacement(banner.placement);
    setSortOrder(String(banner.sortOrder));
    setStartsAt(toDateTimeInputValue(banner.startsAt));
    setEndsAt(toDateTimeInputValue(banner.endsAt));
    setIsActive(banner.isActive);
    setImage(banner.image ?? null);
    resetUploadState();
    setModalOpen(true);
  };

  const uploadBannerFile = async (file: File): Promise<void> => {
    if (uploading) return;
    setLastFile(file);
    setUploading(true);
    setUploadProgress(0);
    setUploadError(null);
    setUploadSuccess(null);
    try {
      const res = await adminService.uploadImages([file], (percent) => {
        setUploadProgress(percent);
      });
      if (res.images[0]) {
        setUploadProgress(100);
        setImage(res.images[0]);
        setUploadSuccess("Banner image uploaded successfully.");
        showToast("Banner image uploaded.", "success");
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Image upload failed.";
      setUploadError(msg);
      showToast(msg, "error");
    } finally {
      setUploading(false);
    }
  };

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    await uploadBannerFile(file);
  };

  const [togglingBannerId, setTogglingBannerId] = useState<string | null>(null);

  const handleSaveBanner = async (): Promise<void> => {
    if (saving) return;
    if (!title.trim()) {
      showToast(
        placement === "strip" ? "Announcement title is required." : "Banner title is required.",
        "error"
      );
      return;
    }
    if (placement === "hero" && !image) {
      showToast("Please upload a banner image.", "error");
      return;
    }
    if (startsAt && endsAt && new Date(endsAt) <= new Date(startsAt)) {
      showToast("End date and time must be later than start date and time.", "error");
      return;
    }

    const payload = {
      image: placement === "strip" ? image ?? null : image,
      title: title.trim(),
      subtitle: subtitle.trim(),
      link: link.trim(),
      placement,
      sortOrder: Number(sortOrder) || 0,
      isActive,
      startsAt: startsAt ? new Date(startsAt).toISOString() : null,
      endsAt: endsAt ? new Date(endsAt).toISOString() : null,
    };

    setSaving(true);
    try {
      if (editing) {
        await adminService.updateBanner(editing._id, payload);
        showToast(placement === "strip" ? "Announcement strip updated." : "Banner updated.", "success");
      } else {
        await adminService.createBanner(payload);
        showToast(placement === "strip" ? "Announcement strip created." : "Banner created.", "success");
      }
      invalidatePublicStoreCache();
      setModalOpen(false);
      await loadMarketing();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to save banner.", "error");
    } finally {
      setSaving(false);
    }
  };

  const toggleBannerActive = async (banner: AdminBanner): Promise<void> => {
    if (togglingBannerId) return;
    setTogglingBannerId(banner._id);
    try {
      await adminService.updateBanner(banner._id, { isActive: !banner.isActive });
      invalidatePublicStoreCache();
      showToast(
        banner.isActive
          ? `"${banner.title}" deactivated.`
          : `"${banner.title}" activated.`,
        "success"
      );
      await loadMarketing();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not update status.", "error");
    } finally {
      setTogglingBannerId(null);
    }
  };

  const openDeleteConfirm = (banner: AdminBanner): void => {
    setDeleteError(null);
    setBannerToDelete(banner);
  };

  const closeDeleteConfirm = (): void => {
    if (deletingId !== null) {
      return;
    }
    setBannerToDelete(null);
    setDeleteError(null);
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (!bannerToDelete || deletingId !== null) {
      return;
    }
    setDeletingId(bannerToDelete._id);
    setDeleteError(null);
    try {
      await adminService.deleteBanner(bannerToDelete._id);
      invalidatePublicStoreCache();
      showToast("Deleted permanently.", "success");
      setBannerToDelete(null);
      await loadMarketing();
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Failed to delete banner. Please try again.";
      setDeleteError(msg);
      showToast(msg, "error");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="ic-admin-stack" aria-labelledby="admin-banners-title">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Storefront Merchandising</p>
          <h1 id="admin-banners-title" className="ic-page-title">
            Banners &amp; Announcement
          </h1>
          <p className="ic-card-subtitle">
            Manage the storefront announcement bar and hero/strip banners.
          </p>
        </div>
        <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
          <Button variant="secondary" onClick={() => openCreate("strip")} disabled={uploading}>
            + New Announcement Strip
          </Button>
          <Button variant="primary" onClick={() => openCreate("hero")} disabled={uploading}>
            + New Banner
          </Button>
        </div>
      </header>

      <section className="ic-admin-stack" aria-labelledby="uploaded-banners-title">
        <div className="ic-row-between">
          <h2 id="uploaded-banners-title" className="ic-card-title" style={{ margin: 0 }}>
            Uploaded Banners
          </h2>
          {!loading && !error ? (
            <Badge variant="neutral">{banners.length} Total</Badge>
          ) : null}
        </div>

        {loading && banners.length === 0 ? (
          <Skeleton variant="banner-grid" count={3} />
        ) : error ? (
          <ErrorState
            title="Could not load banners"
            message={error}
            onRetry={() => void loadMarketing()}
          />
        ) : banners.length === 0 ? (
          <EmptyState
            eyebrow="No Banners"
            title="No banners uploaded yet."
            description="Add a hero or promotional strip banner to showcase featured fabric edits."
            actionLabel="+ New Banner"
            onAction={() => openCreate("hero")}
          />
        ) : (
          <div className="ic-admin-banners-grid">
            {banners.map((b) => {
              const statusInfo = getBannerStatus(b);
              return (
              <article key={b._id} className="ic-admin-banner-card">
                <div className="ic-admin-banner-media">
                  {b.image?.url ? (
                    <MediaImage
                      src={b.image.url}
                      alt={b.title}
                      className="ic-admin-banner-img"
                      loading="lazy"
                    />
                  ) : (
                    <div className="ic-announcement-strip" style={{ height: "100%", padding: "0 12px" }}>
                      <span className="ic-announcement-text">
                        {[b.title, b.subtitle].filter(Boolean).join(" · ")}
                      </span>
                    </div>
                  )}
                </div>

                <div className="ic-admin-banner-body">
                  <div className="ic-admin-banner-top">
                    <div style={{ minWidth: 0 }}>
                      <h3 className="ic-admin-banner-title">{b.title}</h3>
                      {b.subtitle ? (
                        <p className="ic-admin-banner-sub">{b.subtitle}</p>
                      ) : null}
                    </div>
                    <div className="ic-admin-banner-badges">
                      <Badge variant="primary">{b.placement}</Badge>
                      <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
                    </div>
                  </div>

                  <div className="ic-admin-banner-meta">
                    <span className="ic-helper">
                      Order #{b.sortOrder} &middot;{" "}
                      {new Date(b.createdAt).toLocaleDateString("en-IN")}
                      {b.link ? ` · ${b.link}` : ""}
                      {b.startsAt ? ` · Starts ${new Date(b.startsAt).toLocaleString("en-IN")}` : ""}
                      {b.endsAt ? ` · Ends ${new Date(b.endsAt).toLocaleString("en-IN")}` : ""}
                    </span>
                    <div className="ic-admin-banner-actions">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => openEdit(b)}
                        disabled={deletingId !== null}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="text"
                        size="sm"
                        onClick={() => void toggleBannerActive(b)}
                        disabled={deletingId !== null}
                      >
                        {b.isActive ? "Deactivate" : "Activate"}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="ic-btn-danger"
                        aria-label={`Delete banner ${b.title}`}
                        title={`Delete banner ${b.title}`}
                        onClick={() => openDeleteConfirm(b)}
                        disabled={deletingId !== null}
                      >
                        <AppIcon name="delete-bin-line" size={16} />
                        <span>Delete</span>
                      </Button>
                    </div>
                  </div>
                </div>
              </article>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={modalOpen}
        title={
          editing
            ? placement === "strip"
              ? "Edit Announcement Strip"
              : "Edit Banner"
            : placement === "strip"
              ? "Create Announcement Strip"
              : "Create Banner"
        }
        confirmLabel={
          saving
            ? "Saving..."
            : placement === "strip"
              ? "Save Announcement"
              : "Save Banner"
        }
        confirmDisabled={saving || uploading}
        confirmLoading={saving}
        onConfirm={() => void handleSaveBanner()}
        onClose={() => {
          if (!uploading) {
            setModalOpen(false);
          }
        }}
      >
        <div className="ic-admin-banner-form">
          <Input
            id="banner-title"
            label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Input
            id="banner-subtitle"
            label="Subtitle (optional)"
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
          />

          <div className="ic-admin-banner-row-3">
            <Select
              id="banner-placement"
              label="Placement"
              value={placement}
              onChange={(e) => setPlacement(e.target.value as BannerPlacement)}
              options={[
                { label: "Hero", value: "hero" },
                { label: "Strip", value: "strip" },
              ]}
            />
            <Input
              id="banner-sort-order"
              label="Sort Order"
              type="number"
              min="0"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
            />
            <Input
              id="banner-link"
              label="Target Link"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="Enter destination path or URL"
            />
          </div>

          <div className="ic-admin-banner-row-2">
            <Input
              id="banner-starts-at"
              label="Starts At (optional)"
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
            />
            <Input
              id="banner-ends-at"
              label="Ends At (optional)"
              type="datetime-local"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
            />
          </div>

          {placement === "strip" ? (
            <div className="ic-admin-stack" style={{ gap: "var(--space-2)" }}>
              <span className="ic-label">Storefront Preview</span>
              <div className="ic-announcement-strip">
                <div className="ic-announcement-static">
                  <span className="ic-announcement-text">
                    {[title.trim(), subtitle.trim()].filter(Boolean).join(" · ") ||
                      "ANNOUNCEMENT PREVIEW"}
                  </span>
                </div>
              </div>
              <p className="ic-helper" style={{ margin: 0 }}>
                Only one Announcement Strip can be active at a time. Saving an active strip automatically deactivates any previous active strip.
              </p>
            </div>
          ) : (
            <div className="ic-admin-upload-box">
              <label htmlFor="banner-image-file" className="ic-label">
                Banner Image
              </label>
              <input
                id="banner-image-file"
                type="file"
                accept="image/*"
                onChange={(e) => void handleImageUpload(e)}
                disabled={uploading}
                className="ic-admin-file-input"
              />

              {uploading ? (
                <div className="ic-upload-progress-wrap" role="status" aria-live="polite">
                  <div className="ic-row-between">
                    <span className="ic-helper">Uploading banner image...</span>
                    <strong className="ic-upload-pct">{uploadProgress}%</strong>
                  </div>
                  <div className="ic-upload-track">
                    <div
                      className="ic-upload-fill"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              ) : null}

              {uploadSuccess && !uploading ? (
                <p className="ic-pin-ok" role="status">
                  {uploadSuccess}
                </p>
              ) : null}

              {uploadError && !uploading ? (
                <div className="ic-upload-err-box" role="alert">
                  <p className="ic-pin-err">{uploadError}</p>
                  {lastFile ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void uploadBannerFile(lastFile)}
                    >
                      Retry Upload
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {image ? (
                <div className="ic-admin-banner-preview-wrap">
                  <img
                    src={image.url}
                    alt="Uploaded banner preview"
                    className="ic-admin-banner-preview-img"
                  />
                </div>
              ) : null}
            </div>
          )}

          <label className="ic-filter-option">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            <span>Active on storefront</span>
          </label>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(bannerToDelete)}
        title="Delete Banner"
        confirmLabel={
          deletingId !== null
            ? "Deleting..."
            : deleteError
              ? "Retry Delete"
              : "Delete Banner"
        }
        confirmDisabled={deletingId !== null}
        confirmLoading={deletingId !== null}
        onConfirm={() => void handleConfirmDelete()}
        onClose={closeDeleteConfirm}
      >
        {bannerToDelete ? (
          <div className="ic-admin-delete-preview">
            {bannerToDelete.image?.url ? (
              <div className="ic-admin-banner-preview-wrap">
                <img
                  src={bannerToDelete.image.url}
                  alt={bannerToDelete.title}
                  className="ic-admin-banner-preview-img"
                />
              </div>
            ) : null}
            <div className="ic-admin-delete-info">
              <strong className="ic-admin-banner-title">{bannerToDelete.title}</strong>
              <Badge variant="primary">{bannerToDelete.placement}</Badge>
            </div>
            <p className="ic-admin-delete-msg">
              Are you sure you want to permanently delete this banner?
            </p>
            {deleteError ? (
              <div className="ic-admin-upload-error" role="alert">
                <span>{deleteError}</span>
              </div>
            ) : null}
          </div>
        ) : null}
      </ConfirmDialog>
    </section>
  );
}
