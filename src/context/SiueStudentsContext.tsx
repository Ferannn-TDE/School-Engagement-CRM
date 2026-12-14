import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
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

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchSiueStudentData());
      setError(null);
    } catch (err) {
      console.error('fetchSiueStudentData failed:', err);
      setError(loadErrorReason(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (roleLoading) return;
    if (!canEdit) {
      setData(null);
      setError(null);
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
