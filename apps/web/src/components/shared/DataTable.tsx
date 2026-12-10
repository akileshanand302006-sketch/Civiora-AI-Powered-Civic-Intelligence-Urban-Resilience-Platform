import React, { useMemo, useState } from 'react';
import { GlassSurface, GlassButton } from '../../design-system/components';

export interface DataColumn<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  hideOnMobile?: boolean;
  align?: 'left' | 'right' | 'center';
}

interface DataTableProps<T> {
  data: T[];
  columns: DataColumn<T>[];
  keyExtractor: (row: T) => string;
  loading?: boolean;
  emptyTitle?: string;
  emptyMessage?: string;
  pageSize?: number;
  searchPlaceholder?: string;
  searchFilter?: (row: T, term: string) => boolean;
  onRowClick?: (row: T) => void;
  actionsHeader?: string;
}

export function DataTable<T>({
  data,
  columns,
  keyExtractor,
  loading = false,
  emptyTitle = 'No Records Found',
  emptyMessage = 'There are no items matching the current scope or filter.',
  pageSize = 8,
  searchPlaceholder = 'Filter records...',
  searchFilter,
  onRowClick,
}: DataTableProps<T>) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    if (!search.trim() || !searchFilter) return data;
    const term = search.trim().toLowerCase();
    return data.filter((row) => searchFilter(row, term));
  }, [data, search, searchFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  if (loading) {
    return (
      <GlassSurface tier="medium" depth="subtle" className="p-4" style={{ borderRadius: '20px' }}>
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="placeholder-glow mb-3">
            <span className="placeholder col-12 rounded-3" style={{ height: 38, opacity: 0.18 }} />
          </div>
        ))}
      </GlassSurface>
    );
  }

  return (
    <GlassSurface tier="medium" depth="subtle" glow className="p-3 p-md-4" style={{ borderRadius: '20px' }}>
      {searchFilter && (
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <div className="input-group" style={{ maxWidth: 340 }}>
            <span className="input-group-text bg-transparent border-secondary text-secondary">
              <i className="bi bi-search" />
            </span>
            <input
              type="text"
              className="form-control bg-transparent text-light border-secondary"
              placeholder={searchPlaceholder}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <span className="small text-secondary">
            Showing {pageRows.length} of {filtered.length} records
          </span>
        </div>
      )}

      {pageRows.length === 0 ? (
        <div className="text-center py-5">
          <i className="bi bi-inbox fs-1 text-secondary d-block mb-2" />
          <h6 className="fw-semibold mb-1">{emptyTitle}</h6>
          <p className="small text-secondary mb-0">{emptyMessage}</p>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="table-responsive d-none d-md-block">
            <table className="table table-hover align-middle mb-0" style={{ color: 'var(--cp-text-primary)' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--cp-glass-border)' }}>
                  {columns.map((col) => (
                    <th
                      key={col.key}
                      className="small text-uppercase text-secondary fw-semibold py-2 bg-transparent border-0"
                      style={{ textAlign: col.align || 'left', letterSpacing: '0.05em', fontSize: '0.72rem' }}
                    >
                      {col.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row) => (
                  <tr
                    key={keyExtractor(row)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    style={{
                      cursor: onRowClick ? 'pointer' : 'default',
                      borderBottom: '1px solid var(--cp-glass-border-subtle)',
                    }}
                  >
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className="py-3 bg-transparent border-0"
                        style={{ textAlign: col.align || 'left' }}
                      >
                        {col.render(row)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Accessible Cards */}
          <div className="d-md-none d-flex flex-column gap-2">
            {pageRows.map((row) => (
              <div
                key={keyExtractor(row)}
                className="glass-soft p-3"
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                style={{ cursor: onRowClick ? 'pointer' : 'default' }}
              >
                {columns
                  .filter((c) => !c.hideOnMobile)
                  .map((col) => (
                    <div key={col.key} className="d-flex justify-content-between align-items-start gap-2 py-1">
                      <span className="small text-secondary">{col.header}</span>
                      <div className="text-end">{col.render(row)}</div>
                    </div>
                  ))}
              </div>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="d-flex justify-content-between align-items-center mt-3 pt-2 border-top border-secondary border-opacity-25">
              <GlassButton
                type="button"
                variant="secondary"
                size="xs"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </GlassButton>
              <span className="small text-secondary">
                Page {safePage} of {totalPages}
              </span>
              <GlassButton
                type="button"
                variant="secondary"
                size="xs"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </GlassButton>
            </div>
          )}
        </>
      )}
    </GlassSurface>
  );
}
