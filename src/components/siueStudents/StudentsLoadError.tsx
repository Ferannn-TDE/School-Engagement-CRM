import { LoadError } from '../common/ErrorBanner';
import { useSiueStudents } from '../../context/useSiueStudents';

/**
 * Shown where SIUE student counts would be, when they didn't load: the section or column
 * would otherwise just be missing. Nothing for viewers, who never see these counts.
 */
export function StudentsLoadError() {
  const { visible, error, refresh } = useSiueStudents();
  if (!visible || !error) return null;
  return <LoadError title="SIUE student counts couldn’t be loaded" message={error} onRetry={() => void refresh()} />;
}
