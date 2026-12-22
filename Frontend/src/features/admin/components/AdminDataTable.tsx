import { useMemo, useState, type ReactElement, type ReactNode } from "react";
import { Button } from "../../shared/components/Button";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Skeleton } from "../../shared/components/Skeleton";

export type SortDirection = "asc" | "desc";

export interface AdminTableSortState {
  key: string;
  dir: SortDirection;
}

export interface AdminTableColumn<T> {
  key: string;
  label: string;
  dataLabel?: string;
  cellClassName?: string;
  sortable?: boolean;
  sortValue?: (row: T) => string | number | Date | null | undefined;
  render: (row: T) => ReactNode;
}

export interface AdminTablePagination {
  page: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
}

export interface AdminDataTableProps<T> {
  rows: T[];
  columns: Array<AdminTableColumn<T>>;
  getRowId: (row: T) => string;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  errorTitle?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  refreshingLabel?: string;
  pagination?: AdminTablePagination;
  sort?: AdminTableSortState & {
    onSort: (key: string) => void;
  };
  selection?: {
    selectedIds: string[];
    onToggleRow: (id: string) => void;
    onToggleAll: () => void;
    selectAllLabel?: string;
  };
}

export function sortRowsStably<T>(
  rows: T[],
  sortState: AdminTableSortState | null,
  getValue: (row: T) => string | number | Date | null | undefined
): T[] {
  if (!sortState || rows.length <= 1) {
    return rows;
  }
  const factor = sortState.dir === "asc" ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, val: getValue(row) }))
    .sort((a, b) => {
      const av = a.val instanceof Date ? a.val.getTime() : a.val;
      const bv = b.val instanceof Date ? b.val.getTime() : b.val;

      if (av == null && bv == null) return a.index - b.index;
      if (av == null) return 1;
      if (bv == null) return -1;

      let cmp = 0;
      if (typeof av === "number" && typeof bv === "number") {
        cmp = av - bv;
      } else {
        cmp = String(av).localeCompare(String(bv), undefined, {
          numeric: true,
          sensitivity: "base",
        });
      }
      return cmp !== 0 ? cmp * factor : a.index - b.index;
    })
    .map((entry) => entry.row);
}

export function AdminDataTable<T>({
  rows,
  columns,
  getRowId,
  loading,
  error,
  onRetry,
  errorTitle = "Could not load records",
  emptyTitle = "No records found",
  emptyDescription = "Try clearing your search or filters.",
  refreshingLabel = "Updating...",
  pagination,
  sort,
  selection,
}: AdminDataTableProps<T>): ReactElement {
  const [localSort, setLocalSort] = useState<AdminTableSortState | null>(null);
  const activeSort = sort ?? localSort;

  const displayedRows = useMemo(() => {
    if (sort || !localSort) {
      return rows;
    }
    const col = columns.find((c) => c.key === localSort.key);
    if (!col?.sortValue) {
      return rows;
    }
    return sortRowsStably(rows, localSort, col.sortValue);
  }, [rows, columns, sort, localSort]);

  const handleSortClick = (colKey: string): void => {
    if (sort) {
      sort.onSort(colKey);
      return;
    }
    setLocalSort((prev) => {
      if (!prev || prev.key !== colKey) {
        return { key: colKey, dir: "asc" };
      }
      if (prev.dir === "asc") {
        return { key: colKey, dir: "desc" };
      }
      return null;
    });
  };

  if (loading && rows.length === 0) {
    return <Skeleton variant="table" count={6} />;
  }

  if (error) {
    return <ErrorState title={errorTitle} message={error} onRetry={onRetry} />;
  }

  if (rows.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  const allSelected =
    Boolean(selection) &&
    displayedRows.length > 0 &&
    displayedRows.every((r) => selection!.selectedIds.includes(getRowId(r)));

  return (
    <div className="ic-card">
      {loading ? (
        <div style={{ marginBottom: "var(--space-3)" }}>
          <span className="ic-refresh-pill" aria-live="polite">
            {refreshingLabel}
          </span>
        </div>
      ) : null}

      <div className="ic-admin-table-wrap">
        <table className="ic-admin-table">
          <thead>
            <tr>
              {selection ? (
                <th style={{ width: "36px" }}>
                  <input
                    type="checkbox"
                    aria-label={selection.selectAllLabel ?? "Select all rows"}
                    checked={allSelected}
                    onChange={selection.onToggleAll}
                  />
                </th>
              ) : null}
              {columns.map((col) => {
                const isSortable = Boolean(col.sortable || col.sortValue);
                const isSorted = activeSort?.key === col.key;
                const ariaSort = isSortable
                  ? isSorted
                    ? activeSort.dir === "asc"
                      ? "ascending"
                      : "descending"
                    : "none"
                  : undefined;

                return (
                  <th key={col.key} aria-sort={ariaSort}>
                    {isSortable ? (
                      <button
                        type="button"
                        onClick={() => handleSortClick(col.key)}
                        style={{
                          background: "none",
                          border: 0,
                          padding: 0,
                          font: "inherit",
                          color: "inherit",
                          cursor: "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                        }}
                      >
                        <span>{col.label}</span>
                        <span aria-hidden="true">
                          {isSorted ? (activeSort.dir === "asc" ? "↑" : "↓") : "↕"}
                        </span>
                      </button>
                    ) : (
                      col.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {displayedRows.map((row) => {
              const id = getRowId(row);
              return (
                <tr key={id}>
                  {selection ? (
                    <td data-label="Select">
                      <input
                        type="checkbox"
                        aria-label={`Select row ${id}`}
                        checked={selection.selectedIds.includes(id)}
                        onChange={() => selection.onToggleRow(id)}
                      />
                    </td>
                  ) : null}
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      data-label={col.dataLabel ?? col.label}
                      className={col.cellClassName}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {pagination && pagination.totalPages > 1 ? (
        <div
          className="ic-row-between"
          style={{
            marginTop: "var(--space-4)",
            paddingTop: "var(--space-4)",
            borderTop: "1px solid var(--color-border)",
          }}
        >
          <span className="ic-helper">
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <div style={{ display: "flex", gap: "var(--space-2)" }}>
            <Button
              variant="secondary"
              size="sm"
              disabled={pagination.page <= 1}
              onClick={() => pagination.onPageChange(Math.max(1, pagination.page - 1))}
            >
              Previous
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() =>
                pagination.onPageChange(
                  Math.min(pagination.totalPages, pagination.page + 1)
                )
              }
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
