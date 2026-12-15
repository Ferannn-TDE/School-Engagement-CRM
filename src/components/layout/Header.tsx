import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Menu, School, Users, Calendar } from 'lucide-react';
import { useAppContext } from '../../context/useAppContext';
import { useAuth } from '../../context/useAuth';
import { useLayout } from '../../context/useLayout';
import { useGlobalSearch } from '../../hooks/useGlobalSearch';
import { useRegionScope } from '../../context/RegionScopeContext';
import { StateFilter } from '../common/StateFilter';
import { useMediaQuery } from '../../hooks/useMediaQuery';

interface HeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

export function Header({ title, subtitle, actions }: HeaderProps) {
  const { state: pageState } = useAppContext();
  // On pages limited by the state filter, header search still covers everything.
  const scope = useRegionScope();
  const state = scope?.fullState ?? pageState;
  const { user } = useAuth();
  const { toggleSidebar, sidebarOpen } = useLayout();
  const navigate = useNavigate();

  const initials = (() => {
    const meta = user?.user_metadata as { full_name?: string } | undefined;
    if (meta?.full_name) {
      const parts = meta.full_name.trim().split(/\s+/);
      return parts.length >= 2
        ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
        : parts[0][0].toUpperCase();
    }
    return (user?.email?.split('@')[0]?.[0] ?? 'U').toUpperCase();
  })();

  const [query, setQuery] = useState('');
  const [showResults, setShowResults] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  // Below sm the search box doesn't fit in the header: a Search button opens the same
  // search on its own row (audit E07).
  const narrow = useMediaQuery('(max-width: 639px)');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (narrow && searchOpen) searchInput.current?.focus();
  }, [narrow, searchOpen]);
  function closeSearch() {
    setShowResults(false);
    if (narrow) {
      setSearchOpen(false);
      searchButton.current?.focus();
    }
  }

  const results = useGlobalSearch(query, state);
  const totalResults = results.schools.length + results.contacts.length + results.events.length;

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setShowResults(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  function handleNavigate(path: string) {
    navigate(path);
    setQuery('');
    setShowResults(false);
    setSearchOpen(false);
  }

  const searchBox = (
          <div ref={searchRef} className="relative">
            <Search
              size={18}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none"
            />
            <input
              type="search"
              placeholder="Search..."
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setShowResults(true);
              }}
              onFocus={() => setShowResults(true)}
              onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); closeSearch(); } }}
              ref={searchInput}
              className="pl-10 pr-4 py-2 text-sm border border-control-border rounded-lg w-full sm:w-56 lg:w-64 focus:outline-none focus:ring-2 focus:ring-siue-red/30 focus:border-siue-red"
              aria-label="Global search"
            />

            {/* Results dropdown */}
            {showResults && query.trim() && (
              <div className="absolute right-0 top-full mt-1 w-full sm:w-80 bg-white rounded-xl shadow-lg border border-neutral-100 z-50 overflow-hidden">
                {totalResults === 0 ? (
                  <p className="px-4 py-3 text-sm text-neutral-500">
                    No results for &ldquo;{query}&rdquo;
                  </p>
                ) : (
                  <div className="max-h-80 overflow-y-auto divide-y divide-neutral-50">
                    {results.schools.length > 0 && (
                      <div>
                        <p className="px-4 py-2 text-xs font-semibold text-neutral-400 uppercase tracking-wider bg-neutral-50">
                          Schools
                        </p>
                        {results.schools.map((school) => (
                          <button
                            key={school.id}
                            onClick={() => handleNavigate(`/schools/${encodeURIComponent(school.id)}`)}
                            className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-neutral-50 text-left transition-colors"
                          >
                            <School size={15} className="text-neutral-400 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-neutral-800 truncate">{school.name}</p>
                              <p className="text-xs text-neutral-500">{school.county} County</p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                    {results.contacts.length > 0 && (
                      <div>
                        <p className="px-4 py-2 text-xs font-semibold text-neutral-400 uppercase tracking-wider bg-neutral-50">
                          Contacts
                        </p>
                        {results.contacts.map((contact) => (
                          <button
                            key={contact.id}
                            onClick={() => handleNavigate('/contacts')}
                            className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-neutral-50 text-left transition-colors"
                          >
                            <Users size={15} className="text-neutral-400 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-neutral-800 truncate">
                                {contact.firstName} {contact.lastName}
                              </p>
                              <p className="text-xs text-neutral-500 truncate">{contact.email}</p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                    {results.events.length > 0 && (
                      <div>
                        <p className="px-4 py-2 text-xs font-semibold text-neutral-400 uppercase tracking-wider bg-neutral-50">
                          Events
                        </p>
                        {results.events.map((event) => (
                          <button
                            key={event.id}
                            onClick={() => handleNavigate('/events')}
                            className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-neutral-50 text-left transition-colors"
                          >
                            <Calendar size={15} className="text-neutral-400 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-neutral-800 truncate">{event.name}</p>
                              <p className="text-xs text-neutral-500 truncate">{event.location}</p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
  );

  const searchToggle = narrow && (
    <button
      ref={searchButton}
      type="button"
      onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
      className="shrink-0 p-2.5 pointer-coarse:min-h-11 pointer-coarse:min-w-11 inline-flex items-center justify-center rounded-control hover:bg-neutral-50 text-neutral-600 hover:text-neutral-800 transition-colors"
      aria-label="Search"
      aria-expanded={searchOpen}
    >
      <Search size={20} aria-hidden="true" />
    </button>
  );
  const pageControls = scope || actions;

  return (
    <header className="sticky top-0 z-30 bg-white/80 backdrop-blur-sm border-b border-neutral-100">
      {/* On a phone: menu, title and Search on one row, the page's own controls on the next
          (no avatar), so the header stays short. Wider: the page's controls sit beside the title. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:gap-y-3 px-4 sm:px-6 lg:px-8 py-2 sm:py-4">
        <div className="flex min-w-0 flex-1 sm:flex-none items-center gap-3">
          <button
            onClick={toggleSidebar}
            className="lg:hidden shrink-0 p-2.5 -ml-2 pointer-coarse:min-h-11 pointer-coarse:min-w-11 inline-flex items-center justify-center rounded-control hover:bg-neutral-50 text-neutral-500 hover:text-neutral-700 transition-colors"
            aria-label="Open menu"
            aria-expanded={sidebarOpen}
          >
            <Menu size={20} />
          </button>
          <div className="min-w-0 flex-1">
            {/* Design system page title: 28/36 bold from 640 px; smaller on phones, where the header is tight. */}
            <h1 className="text-xl font-bold sm:text-page-title text-ink break-words">{title}</h1>
            {/* The one-line scope: kept to one line on a phone (in full on hover and from 640 px). */}
            {subtitle && <p className="text-sm text-supporting sm:mt-0.5 max-sm:truncate" title={subtitle}>{subtitle}</p>}
          </div>
          {searchToggle}
        </div>

        {(pageControls || !narrow) && (
          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-4 max-sm:w-full">
            {scope && <StateFilter />}
            {actions}
            {!narrow && searchBox}
            {!narrow && (
              <div className="w-8 h-8 rounded-full bg-siue-red text-white flex items-center justify-center text-sm font-semibold shrink-0" aria-hidden="true">
                {initials}
              </div>
            )}
          </div>
        )}
        {narrow && searchOpen && <div className="basis-full">{searchBox}</div>}
      </div>
    </header>
  );
}
