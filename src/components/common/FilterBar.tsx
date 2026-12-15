import { useId } from 'react';
import { Search } from 'lucide-react';
import { Card } from './Card';
import { Select } from './Select';
import { Button } from './Button';

interface FilterOption {
  value: string;
  label: string;
}

export interface FilterConfig {
  /** The visible label above the select, e.g. "County" (audit E04). */
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: FilterOption[];
  placeholder?: string;
  className?: string;
}

interface FilterBarProps {
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  filters: FilterConfig[];
  onClear?: () => void;
}

export function FilterBar({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search...',
  filters,
  onClear,
}: FilterBarProps) {
  // Search counts too: "Clear filters" empties it as well.
  const hasActiveFilters = filters.some((f) => f.value !== '') || !!searchValue;
  const searchId = useId();

  return (
    <Card>
      {/* Search takes the room left; each filter a fixed width beside it, so they share a
          row on a wide screen and stack on a phone. */}
      <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
        {onSearchChange !== undefined && (
          <div className="w-full sm:w-auto sm:flex-1 sm:min-w-60">
            <label htmlFor={searchId} className="block text-label text-neutral-700 mb-1">Search</label>
            <div className="relative">
              <Search size={18} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
              <input
                id={searchId}
                type="search"
                placeholder={searchPlaceholder}
                value={searchValue ?? ''}
                onChange={(e) => onSearchChange(e.target.value)}
                className="w-full min-h-11 pl-10 pr-4 py-2 text-base border border-control-border rounded-control bg-white focus:outline-none focus:ring-2 focus:ring-siue-red/30 focus:border-siue-red"
              />
            </div>
          </div>
        )}
        {filters.map((filter, i) => (
          <div key={i} className="w-full sm:w-52 sm:flex-none">
            <Select
              label={filter.label}
              options={filter.options}
              placeholder={filter.placeholder}
              value={filter.value}
              onChange={(e) => filter.onChange(e.target.value)}
              className={filter.className}
            />
          </div>
        ))}
        {onClear && hasActiveFilters && (
          <Button variant="ghost" onClick={() => { onClear(); onSearchChange?.(''); }} className="pointer-fine:min-h-11">
            Clear filters
          </Button>
        )}
      </div>
    </Card>
  );
}
