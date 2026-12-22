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
import type { AdminCategory } from "../types/admin.types";

export function AdminCategoriesPage(): ReactElement {
  const { showToast } = useToast();

  const [items, setItems] = useState<AdminCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminCategory | null>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AdminCategory | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadCategories = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminService.getCategories();
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load categories.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  const openCreate = (): void => {
    setEditing(null);
    setName("");
    setSlug("");
    setSortOrder(String(items.length + 1));
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (cat: AdminCategory): void => {
    setEditing(cat);
    setName(cat.name);
    setSlug(cat.slug);
    setSortOrder(String(cat.sortOrder));
    setIsActive(cat.isActive);
    setModalOpen(true);
  };

  const handleSave = async (event?: FormEvent<HTMLFormElement>): Promise<void> => {
    event?.preventDefault();
    if (!name.trim()) {
      showToast("Category name is required.", "error");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        slug: slug.trim() || undefined,
        sortOrder: Number(sortOrder) || 0,
        isActive,
      };
      if (editing) {
        await adminService.updateCategory(editing._id, payload);
        showToast("Category updated.", "success");
      } else {
        await adminService.createCategory(payload);
        showToast("Category created.", "success");
      }
      setModalOpen(false);
      await loadCategories();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to save category.", "error");
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (cat: AdminCategory): Promise<void> => {
    try {
      await adminService.updateCategory(cat._id, { isActive: !cat.isActive });
      showToast(
        cat.isActive ? `${cat.name} hidden.` : `${cat.name} activated.`,
        "success"
      );
      await loadCategories();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not update category.", "error");
    }
  };

  const handleDeleteConfirm = async (): Promise<void> => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await adminService.deleteCategory(deleteTarget._id);
      invalidatePublicProductsCache();
      showToast(`Category "${deleteTarget.name}" deleted.`, "success");
      setDeleteTarget(null);
      setModalOpen(false);
      await loadCategories();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Could not delete category.";
      setDeleteError(msg);
      showToast(msg, "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section aria-labelledby="admin-categories-title">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Fabric Taxonomy</p>
          <h1 id="admin-categories-title" className="ic-page-title">
            Categories ({items.length})
          </h1>
          <p className="ic-card-subtitle">
            Define core fabric types such as Silk, Cotton &amp; Mulmul, Georgette, and Linen.
          </p>
        </div>

        <Button variant="primary" size="sm" onClick={openCreate}>
          + New Category
        </Button>
      </header>

      {loading && items.length === 0 ? (
        <Skeleton variant="table" count={5} />
      ) : error ? (
        <ErrorState title="Could not load categories" message={error} onRetry={() => void loadCategories()} />
      ) : items.length === 0 ? (
        <EmptyState
          eyebrow="Taxonomy"
          title="No categories yet"
          description="Create fabric categories or run npm run seed:catalogue."
          actionLabel="Create Category"
          onAction={openCreate}
        />
      ) : (
        <div className="ic-card">
          <div className="ic-admin-table-wrap">
            <table className="ic-admin-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Name</th>
                  <th>Slug</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((cat) => (
                  <tr key={cat._id}>
                    <td data-label="Order">{cat.sortOrder}</td>
                    <td data-label="Name">
                      <strong>{cat.name}</strong>
                    </td>
                    <td data-label="Slug">
                      <code>{cat.slug}</code>
                    </td>
                    <td data-label="Status">
                      <Badge variant={cat.isActive ? "success" : "warning"}>
                        {cat.isActive ? "Active" : "Hidden"}
                      </Badge>
                    </td>
                    <td data-label="Actions">
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        <Button variant="secondary" size="sm" onClick={() => openEdit(cat)}>
                          Edit
                        </Button>
                        <Button
                          variant="text"
                          size="sm"
                          onClick={() => void toggleActive(cat)}
                        >
                          {cat.isActive ? "Hide" : "Show"}
                        </Button>
                        <Button
                          variant="text"
                          size="sm"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTarget(cat);
                          }}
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
        </div>
      )}

      <ConfirmDialog
        open={modalOpen}
        title={editing ? "Edit Category" : "New Category"}
        confirmLabel={saving ? "Saving..." : "Save Category"}
        confirmDisabled={saving}
        onConfirm={() => void handleSave()}
        onClose={() => setModalOpen(false)}
      >
        <form className="ic-form" onSubmit={(e) => void handleSave(e)}>
          <Input
            id="cat-name"
            label="Category Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <Input
            id="cat-slug"
            label="Slug (optional)"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="Enter category slug"
          />
          <Input
            id="cat-order"
            label="Sort Order"
            type="number"
            min="0"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value)}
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
                Delete Category
              </Button>
            </div>
          ) : null}
        </form>
      </ConfirmDialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Category"
        description={
          deleteTarget
            ? `Delete category "${deleteTarget.name}" (${deleteTarget.slug})? This cannot be undone.`
            : undefined
        }
        confirmLabel={deleting ? "Deleting..." : "Delete Category"}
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
