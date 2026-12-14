import { useEffect, useRef, useState, type ReactNode } from 'react';
import { classNames } from '../../utils/helpers';

/**
 * A box that scrolls sideways when its table is wider than the screen (audit E02).
 * While it does, it is a named region that Tab can reach, so keyboard users can
 * scroll it with the arrow keys; when everything fits it is a plain box and Tab skips it.
 */
export function ScrollRegion({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Fires once on observe, then whenever the box or its content changes size.
    const observer = new ResizeObserver(() => setOverflows(el.scrollWidth > el.clientWidth + 1));
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={classNames('overflow-x-auto', className)}
      {...(overflows ? { tabIndex: 0, role: 'region', 'aria-label': `${label}, scrolls sideways` } : {})}
    >
      {children}
    </div>
  );
}
