import { useEffect, useState } from 'react';
import { todayDay } from '../utils/activityDates';

/**
 * Today in Chicago (docs/numbers.md R1), kept current on an open page: it moves on
 * within a minute of Chicago midnight, and as soon as the tab is looked at again.
 */
export function useToday(): string {
  const [today, setToday] = useState(() => todayDay());
  useEffect(() => {
    const check = () => setToday(todayDay());
    const timer = window.setInterval(check, 60_000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return today;
}
