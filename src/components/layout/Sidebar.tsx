import { useEffect, useRef, useSyncExternalStore } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Bug } from 'lucide-react';
import { classNames } from '../../utils/helpers';
import { useLayout } from '../../context/useLayout';
import { rememberedUrl } from '../../hooks/usePlaceMemory';
import { navGroups, REGION_PATHS } from './navigation';
import { rememberedRegion } from '../../hooks/useStateFilter';
import { parseRegion, type Region } from '../../utils/region';
import { useRole } from '../../context/useRole';
import { currentOpener, focusables, restoreFocus, trapTab } from '../common/dialogStack';

/** Below lg the menu is a drawer over the page; from lg it is always there. */
const DRAWER_QUERY = '(max-width: 1023.98px)';
const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(DRAWER_QUERY);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};
const isDrawer = () => window.matchMedia(DRAWER_QUERY).matches;

/** A tab's last address, carrying the current All / IL / MO choice to pages it affects. */
function linkFor(path: string, region: Region): string {
  const url = rememberedUrl(path);
  if (!REGION_PATHS.has(path)) return url;
  const [base, query = ''] = url.split('?');
  const params = new URLSearchParams(query);
  if (region) params.set('state', region);
  else params.delete('state');
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export function Sidebar() {
  const { sidebarOpen, closeSidebar, setReportOpen } = useLayout();
  const { canEdit } = useRole();
  // Re-render on every navigation so each link points at that page's last address.
  const location = useLocation();
  // On a filtered page the current address holds the live choice; elsewhere use the
  // last one remembered. (The remembered copy is saved just after a page draws, so
  // reading it here would lag one step behind.)
  const region = REGION_PATHS.has(location.pathname)
    ? parseRegion(new URLSearchParams(location.search).get('state'))
    : rememberedRegion();

  // The open drawer is a dialog (audit E01): the page behind is inert, focus moves in and
  // stays in, Escape closes it, and focus goes back to the menu button.
  const drawer = useSyncExternalStore(subscribe, isDrawer);
  const asDialog = sidebarOpen && drawer;
  const asideRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const aside = asideRef.current;
    if (!asDialog || !aside) return;
    const opener = currentOpener();
    const behind = [document.getElementById('main-content'), document.querySelector('.skip-nav')];
    behind.forEach((el) => el?.setAttribute('inert', ''));
    focusables(aside)[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); closeSidebar(); }
      else trapTab(e, aside);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      behind.forEach((el) => el?.removeAttribute('inert'));
      restoreFocus(opener);
    };
  }, [asDialog, closeSidebar]);

  return (
    <>
      {/* Backdrop — mobile only, closes sidebar on tap */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/30 z-30 lg:hidden"
          aria-hidden="true"
          onClick={closeSidebar}
        />
      )}

      <aside
        ref={asideRef}
        role={asDialog ? 'dialog' : undefined}
        aria-modal={asDialog ? true : undefined}
        aria-label={asDialog ? 'Menu' : undefined}
        className={classNames(
          'fixed left-0 top-0 h-screen w-64 bg-white border-r border-neutral-100 flex flex-col z-40',
          // Closed on a small screen: off to the side and out of the Tab order. Visible at
          // once on opening (so focus can move in); hidden only after the slide on closing.
          sidebarOpen
            ? 'translate-x-0 transition-transform duration-300'
            : 'max-lg:invisible -translate-x-full lg:translate-x-0 transition-[transform,visibility] duration-300'
        )}
      >
        {/* Logo */}
        <div className="px-6 py-5 border-b border-neutral-100">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-siue-red rounded-lg flex items-center justify-center">
              <span className="text-white font-bold text-sm">SoE</span>
            </div>
            <div>
              {/* Not a heading: each page's title is its one main heading. */}
              <p className="text-sm font-bold text-neutral-800 leading-tight">SIUE Engineering</p>
              <p className="text-xs text-neutral-500">Engagement CRM</p>
            </div>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-3 py-3 overflow-y-auto" aria-label="Main navigation">
          {navGroups.map((group) => (
            <div key={group.label} className="mb-1">
              <p className="px-3 pt-3 pb-1 text-xs font-semibold text-neutral-500 uppercase tracking-wider">
                {group.label}
              </p>
              <div className="space-y-0.5">
                {group.items.filter((item) => canEdit || !item.editsOnly).map((item) => (
                  <NavLink
                    key={item.to}
                    to={linkFor(item.to, region)}
                    end={item.to === '/'}
                    onClick={closeSidebar}
                    className={({ isActive }) =>
                      classNames(
                        'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                        isActive
                          ? 'bg-neutral-100 text-siue-red'
                          : 'text-neutral-500 hover:bg-neutral-50 hover:text-neutral-700'
                      )
                    }
                  >
                    <item.icon size={20} />
                    <span>{item.label}</span>
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        {/* On a phone "Report a problem" is here, not floating over the page. */}
        <div className="px-3 pb-2 sm:hidden">
          <button
            type="button"
            onClick={() => { closeSidebar(); setReportOpen(true); }}
            className="flex w-full items-center gap-3 px-3 py-2.5 min-h-11 rounded-lg text-sm font-medium text-neutral-500 hover:bg-neutral-50 hover:text-neutral-700"
          >
            <Bug size={20} aria-hidden="true" />
            Report a problem
          </button>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-neutral-100">
          <p className="text-xs text-neutral-500">School of Engineering</p>
          <p className="text-xs text-neutral-500">Southern Illinois University Edwardsville</p>
        </div>
      </aside>
    </>
  );
}
