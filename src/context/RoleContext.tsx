import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePendingLoad } from '../hooks/useLoadedMark';
import { RoleContext } from './useRole';
import { fetchMyRole, isRolesMissing, type Role } from '../services/rolesService';
import { createRoleReader, startRoleChecks } from '../utils/roleWatch';
import { useAuth } from './useAuth';

/**
 * The signed-in account's role (db/023), for showing or hiding controls. The database
 * is the real check: hiding a button here never grants or removes access.
 */
export function RoleProvider({ children }: { children: ReactNode }) {
  const [role, setRole] = useState<Role>('viewer');
  const [rolesEnabled, setRolesEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  // Marks the page loaded for automated checks once this data is in (hooks/useLoadedMark).
  usePendingLoad(loading);

  // Reads the role and uses the newest answer (utils/roleWatch).
  const [refresh] = useState(() => createRoleReader(fetchMyRole, isRolesMissing, (answer) => {
    setRole(answer.role);
    setRolesEnabled(answer.enabled);
    setLoading(false);
  }));

  // Read again every 15 seconds, when the tab regains focus, and on every sign-in event
  // for this account: a role an admin changed reaches an open tab without a reload.
  const { sessionVersion } = useAuth();
  useEffect(() => {
    void refresh();
  }, [refresh, sessionVersion]);
  useEffect(() => startRoleChecks(() => void refresh()), [refresh]);

  const value = useMemo(
    () => ({
      role,
      canEdit: role === 'admin' || role === 'editor',
      isAdmin: role === 'admin',
      loading,
      rolesEnabled,
      refresh,
    }),
    [role, loading, rolesEnabled, refresh]
  );
  return <RoleContext.Provider value={value}>{children}</RoleContext.Provider>;
}
