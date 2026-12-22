import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from "react";
import { ApiError } from "../../shared/api/apiClient";
import { invalidatePublicProductsCache } from "../../shared/api/publicProducts.service";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { adminService } from "../services/admin.service";
import type { AdminCollection } from "../types/admin.types";

export function AdminCollectionsPage(): ReactElement {
  const { showToast } = useToast();

  const [items, setItems] = useState<AdminCollection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminCollection | null>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AdminCollection | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadCollections = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminService.getCollections();
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load collections.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCollections();
  }, [loadCollections]);

  const openCreate = (): void => {
    setEditing(null);
    setName("");
    setSlug("");
    setDescription("");
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (col: AdminCollection): void => {
    setEditing(col);
    setName(col.name);
    setSlug(col.slug);
    setDescription(col.description);
    setIsActive(col.isActive);
    setModalOpen(true);
  };

  const handleSave = async (event?: FormEvent<HTMLFormElement>): Promise<void> => {
    event?.preventDefault();
    if (!name.trim()) {
      showToast("Collection name is required.", "error");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        slug: slug.trim() || undefined,
        description: description.trim(),
        isActive,
      };
      if (editing) {
        await adminService.updateCollection(editing._id, payload);
        showToast("Collection updated.", "success");
      } else {
        await adminService.createCollection(payload);
        showToast("Collection created.", "success");
      }
      setModalOpen(false);
      await loadCollections();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to save collection.", "error");
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (col: AdminCollection): Promise<void> => {
    try {
      await adminService.updateCollection(col._id, { isActive: !col.isActive });
      showToast(
        col.isActive ? `${col.name} hidden.` : `${col.name} activated.`,
        "success"
      );
      await loadCollections();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not update collection.", "error");
    }
  };

  const handleDeleteConfirm = async (): Promise<void> => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await adminService.deleteCollection(deleteTarget._id);
      invalidatePublicProductsCache();
      showToast(`Collection "${deleteTarget.name}" deleted.`, "success");
      setDeleteTarget(null);
      setModalOpen(false);
      await loadCollections();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Could not delete collection.";
      setDeleteError(msg);
      showToast(msg, "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section aria-labelledby="admin-collections-title">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Editorial Edits</p>
          <h1 id="admin-collections-title" className="ic-page-title">
            Collections ({items.length})
          </h1>
          <p className="ic-card-subtitle">
            Curated seasonal edits such as Festive Edit, Wedding Edit, and Everyday Handloom.
          </p>
        </div>

        <Button variant="primary" size="sm" onClick={openCreate}>
          + New Collection
        </Button>
      </header>

      {loading && items.length === 0 ? (
        <Skeleton variant="table" count={5} />
      ) : error ? (
        <ErrorState title="Could not load collections" message={error} onRetry={() => void loadCollections()} />
      ) : items.length === 0 ? (
        <EmptyState
          eyebrow="Collections"
          title="No collections yet"
          description="Create curated edits or run npm run seed:catalogue."
          actionLabel="Create Collection"
          onAction={openCreate}
        />
      ) : (
        <div className="ic-card">
          <div className="ic-admin-table-wrap">
            <table className="ic-admin-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Slug</th>
                  <th>Description</th>
                  <th>Status &amp; Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((col) => (
                  <tr key={col._id}>
                    <td data-label="Name">
                      <strong>{col.name}</strong>
                    </td>
                    <td data-label="Slug">
                      <code>{col.slug}</code>
                    </td>
                    <td data-label="Description">{col.description || "—"}</td>
                    <td data-label="Status & Actions" className="ic-admin-collection-cell">
                      <div className="ic-admin-collection-status-actions">
                        <Badge variant={col.isActive ? "success" : "warning"}>
                          {col.isActive ? "Active" : "Hidden"}
                        </Badge>
                        <div className="ic-admin-collection-actions-group">
                          <Button variant="secondary" size="sm" onClick={() => openEdit(col)}>
                            Edit
                          </Button>
                          <Button
                            variant="text"
                            size="sm"
                            onClick={() => void toggleActive(col)}
                          >
                            {col.isActive ? "Hide" : "Show"}
                          </Button>
                          <Button
                            variant="text"
                            size="sm"
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(col);
                            }}
                          >
                            Delete
                          </Button>
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={modalOpen}
        title={editing ? "Edit Collection" : "New Collection"}
        confirmLabel={saving ? "Saving..." : "Save Collection"}
        confirmDisabled={saving}
        onConfirm={() => void handleSave()}
        onClose={() => setModalOpen(false)}
      >
        <form className="ic-form" onSubmit={(e) => void handleSave(e)}>
          <Input
            id="col-name"
            label="Collection Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <Input
            id="col-slug"
            label="Slug (optional)"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="Enter collection slug"
          />
          <Input
            id="col-desc"
            label="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <label className="ic-filter-option">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            <span>Active on storefront</span>
          </label>
          {editing ? (
            <div style={{ paddingTop: "var(--space-2)" }}>
              <Button
                type="button"
                variant="text"
                size="sm"
                onClick={() => {
                  setDeleteError(null);
                  setDeleteTarget(editing);
                }}
              >
                Delete Collection
              </Button>
            </div>
          ) : null}
        </form>
      </ConfirmDialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Collection"
        description={
          deleteTarget
            ? `Delete collection "${deleteTarget.name}" (${deleteTarget.slug})? Products will not be deleted, and deletion is blocked if products still reference this collection.`
            : undefined
        }
        confirmLabel={deleting ? "Deleting..." : "Delete Collection"}
        confirmDisabled={deleting}
        confirmLoading={deleting}
        onConfirm={() => void handleDeleteConfirm()}
        onClose={() => {
          if (!deleting) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      >
        {deleteError ? (
          <div className="ic-alert ic-alert-error" role="alert" style={{ display: "grid", gap: "var(--space-2)" }}>
            <span>{deleteError}</span>
            <div>
              <Button variant="secondary" size="sm" to="/admin/products">
                View Products
              </Button>
            </div>
          </div>
        ) : null}
      </ConfirmDialog>
    </section>
  );
}
