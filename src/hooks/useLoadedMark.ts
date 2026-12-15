import { useLayoutEffect } from 'react';

/**
 * Marks the page as loaded for automated checks, and changes nothing anyone sees.
 *
 * Every component that reads data when it appears calls usePendingLoad(waiting) with
 * "the data is needed and not in yet". The layout calls useLoadedMark(ready) with the
 * shared data's state. When nothing is waiting, #main-content gets
 * data-loaded="<the page's path>"; while anything is, the attribute is removed. The
 * browser checks wait for that instead of for the network to go quiet, which could
 * hang under load (e2e/helpers.ts open()).
 *
 * The count lives outside React so that loads registering in the same render as the
 * layout are all counted before the mark is set; a short delay lets a load that starts
 * as another finishes register too.
 */
let pending = 0;
let layoutReady = false;
let timer: ReturnType<typeof setTimeout> | undefined;

const SETTLE_MS = 50;

function refresh() {
  if (timer) clearTimeout(timer);
  timer = undefined;
  const main = document.getElementById('main-content');
  main?.removeAttribute('data-loaded');
  if (pending > 0 || !layoutReady) return;
  timer = setTimeout(() => {
    timer = undefined;
    if (pending === 0 && layoutReady) {
      document.getElementById('main-content')?.setAttribute('data-loaded', window.location.pathname);
    }
  }, SETTLE_MS);
}

/** Counts this component as loading while `waiting` is true. */
export function usePendingLoad(waiting: boolean) {
  useLayoutEffect(() => {
    if (!waiting) return;
    pending += 1;
    refresh();
    return () => {
      pending -= 1;
      refresh();
    };
  }, [waiting]);
}

/** For the layout: the shared data is in (`ready`), and the page (`path`) has changed. */
export function useLoadedMark(ready: boolean, path: string) {
  useLayoutEffect(() => {
    layoutReady = ready;
    refresh();
  }, [ready, path]);
  useLayoutEffect(() => () => {
    layoutReady = false;
    refresh();
  }, []);
}
