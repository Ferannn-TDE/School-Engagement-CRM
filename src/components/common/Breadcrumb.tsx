import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { Badge } from './Badge';

type TagVariant = 'default' | 'success' | 'warning' | 'error' | 'info';

export interface BreadcrumbCrumb {
  label: string;
  href?: string;
}

export interface BreadcrumbTag {
  label: string;
  variant?: TagVariant;
  className?: string;
}

interface BreadcrumbProps {
  crumbs: BreadcrumbCrumb[];
  tags?: BreadcrumbTag[];
}

/**
 * Where this page sits: a navigation list, the current page marked (design system
 * "Page shell": breadcrumb, then title). Side padding matches the header's gutters.
 */
export function Breadcrumb({ crumbs, tags }: BreadcrumbProps) {
  if (crumbs.length < 2) return null;
  return (
    <div className="px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center gap-2 bg-white border-b border-neutral-200">
      <nav aria-label="Breadcrumb" className="min-w-0">
        <ol className="flex flex-wrap items-center gap-2">
          {crumbs.map((crumb, i) => (
            <li key={i} className="flex min-w-0 items-center gap-2">
              {i > 0 && <ChevronRight size={14} className="text-neutral-300 shrink-0" aria-hidden="true" />}
              {crumb.href ? (
                <Link
                  to={crumb.href}
                  className="text-sm text-neutral-500 hover:text-neutral-700 transition-colors cursor-pointer shrink-0"
                >
                  {crumb.label}
                </Link>
              ) : (
                <span aria-current="page" className="text-sm font-semibold text-ink truncate">
                  {crumb.label}
                </span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      {tags && tags.length > 0 && (
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {tags.map((tag, i) => (
            <Badge key={i} variant={tag.variant ?? 'default'} className={tag.className}>
              {tag.label}
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}
