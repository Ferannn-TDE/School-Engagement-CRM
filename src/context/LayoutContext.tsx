import { useCallback, useState, type ReactNode } from 'react';
import { LayoutContext } from './useLayout';

export interface LayoutContextValue {
  sidebarOpen: boolean;
  toggleSidebar: () => void;
  closeSidebar: () => void;
  /** The "Report a problem" form: opened by the floating button, or from the menu on phones. */
  reportOpen: boolean;
  setReportOpen: (open: boolean) => void;
}

export function LayoutProvider({ children }: { children: ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const toggleSidebar = useCallback(() => setSidebarOpen((v) => !v), []);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  const [reportOpen, setReportOpen] = useState(false);

  return (
    <LayoutContext.Provider value={{ sidebarOpen, toggleSidebar, closeSidebar, reportOpen, setReportOpen }}>
      {children}
    </LayoutContext.Provider>
  );
}
