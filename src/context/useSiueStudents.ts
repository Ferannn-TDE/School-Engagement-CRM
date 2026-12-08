import { createContext, useContext } from 'react';
import type { SiueStudentData } from '../types/siueStudents';

export interface SiueStudentsContextValue {
  /** The current uploads' counts; null for viewers (they never see these) and until loaded. */
  data: SiueStudentData | null;
  /** True when the account can see SIUE student counts (editors and admins). */
  visible: boolean;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

// Kept apart from SiueStudentsContext.tsx so that file exports only components (fast refresh).
export const SiueStudentsContext = createContext<SiueStudentsContextValue | null>(null);

const OUTSIDE: SiueStudentsContextValue = {
  data: null, visible: false, loading: false, error: null, refresh: async () => {},
};

/** Outside the provider (tests, the sign-in pages) nothing is visible. */
export function useSiueStudents(): SiueStudentsContextValue {
  return useContext(SiueStudentsContext) ?? OUTSIDE;
}
