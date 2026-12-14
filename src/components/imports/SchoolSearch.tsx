import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Badge } from '../common/Badge';
import { searchSchools, type MatchSchool } from '../../utils/activityImportMatch';

const placeLabel = (s: { city: string; state: string }) => [s.city, s.state].filter(Boolean).join(', ');

/** Finds one school by typing part of its name or city. */
export function SchoolSearch({ schools, preferState, onPick }: { schools: MatchSchool[]; preferState: string; onPick: (s: MatchSchool) => void }) {
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchSchools(query, schools, preferState), [query, schools, preferState]);
  return (
    <div className="mt-2 max-w-md">
      <label className="relative block">
        <span className="sr-only">Search for a school</span>
        <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search schools by name or city"
          className="w-full pl-8 pr-3 py-1.5 text-sm border border-neutral-300 rounded-md focus:outline-none focus:ring-2 focus:ring-siue-red"
        />
      </label>
      {query.trim() && (
        <ul className="mt-1 border border-neutral-200 rounded-md divide-y divide-neutral-100 bg-white">
          {results.length === 0 && <li className="px-3 py-2 text-xs text-neutral-500">No school starts with those words.</li>}
          {results.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => { onPick(s); setQuery(''); }}
                className="w-full text-left px-3 py-1.5 text-sm hover:bg-neutral-50"
              >
                {s.name} <span className="text-neutral-500">({placeLabel(s)})</span>
                {s.archived && <Badge variant="default" className="ml-2">Archived</Badge>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
