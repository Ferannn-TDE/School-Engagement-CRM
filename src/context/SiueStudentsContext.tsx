import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePendingLoad } from '../hooks/useLoadedMark';
import { SiueStudentsContext } from './useSiueStudents';
import { useRole } from './useRole';
import { fetchSiueStudentData } from '../services/siueStudentsService';
import { loadErrorReason } from '../utils/writeErrors';
import type { SiueStudentData } from '../types/siueStudents';

/**
 * SIUE student counts (db/033), loaded only for editors and admins. Viewers never ask:
 * the database would return no rows anyway, and pages hide every SIUE students section
 * for them rather than show zeros. A failed load doesn't stop the rest of the app.
 */
export function SiueStudentsProvider({ children }: { children: ReactNode }) {
  const { canEdit, loading: roleLoading } = useRole();
  const [data, setData] = useState<SiueStudentData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Marks the page loaded for automated checks once this data is in (hooks/useLoadedMark).
  usePendingLoad(roleLoading || (canEdit && data === null && error === null));

  // Only the newest load counts, and a demotion ends any still running: counts that
  // arrive after it are dropped, not kept for later.
  const newest = useRef(0);
  const load = useCallback(async () => {
    const mine = ++newest.current;
    setLoading(true);
    try {
      const fresh = await fetchSiueStudentData();
      if (mine !== newest.current) return;
      setData(fresh);
      setError(null);
    } catch (err) {
      if (mine !== newest.current) return;
      console.error('fetchSiueStudentData failed:', err);
      setError(loadErrorReason(err));
    } finally {
      if (mine === newest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (roleLoading) return;
    if (!canEdit) {
      newest.current++;
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    void load();
  }, [canEdit, roleLoading, load]);

  const value = useMemo(
    () => ({ data: canEdit ? data : null, visible: canEdit, loading, error, refresh: load }),
    [canEdit, data, loading, error, load]
  );
  return <SiueStudentsContext.Provider value={value}>{children}</SiueStudentsContext.Provider>;
}
