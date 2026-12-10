import React from 'react';
import { Link } from 'react-router-dom';

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

export const Breadcrumbs: React.FC<{ items: BreadcrumbItem[] }> = ({ items }) => {
  if (!items || items.length === 0) return null;

  return (
    <nav aria-label="Breadcrumb" className="mb-1">
      <ol className="breadcrumb mb-0 small" style={{ fontSize: '0.75rem' }}>
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          return (
            <li
              key={`${item.label}-${idx}`}
              className={`breadcrumb-item d-inline-flex align-items-center ${isLast ? 'active text-info fw-semibold' : ''}`}
              aria-current={isLast ? 'page' : undefined}
            >
              {idx > 0 && (
                <i className="bi bi-chevron-right mx-1 text-secondary" style={{ fontSize: '0.62rem' }} aria-hidden="true" />
              )}
              {item.to && !isLast ? (
                <Link to={item.to} className="text-secondary text-decoration-none">
                  {item.label}
                </Link>
              ) : (
                <span>{item.label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};
