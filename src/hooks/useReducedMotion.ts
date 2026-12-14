import { useSyncExternalStore } from 'react';

/**
 * Whether the person has asked their device to reduce motion (audit E09). CSS handles
 * animations and transitions (index.css); this covers motion started from script,
 * such as smooth scrolling and chart animations.
 */
const QUERY = '(prefers-reduced-motion: reduce)';

export const prefersReducedMotion = () => window.matchMedia(QUERY).matches;

const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};

export function useReducedMotion() {
  return useSyncExternalStore(subscribe, prefersReducedMotion);
}

/** 'smooth' normally, 'auto' (a jump) when motion is reduced. */
export const scrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? 'auto' : 'smooth');
