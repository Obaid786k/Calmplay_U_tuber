import { useEffect, useLayoutEffect, useRef } from 'react';
import { useUi } from '@/features/ui/UiProvider';

const GIVE_UP_MS = 2000; // a page's list comes from the database: wait this long for it to be tall enough

/**
 * Every screen shares one scroller, so a page used to open as far down as the last one was left.
 * Now: a new page opens at its top; going back to one (Home, always) returns to where you were.
 * The player always opens at the video.
 *
 * Below lg the column around <main> scrolls, from lg up <main> itself.
 */
export function usePageScroll(columnRef, mainRef) {
  const { place, cameThrough } = useUi();
  const placeRef = useRef(place);
  const kept = useRef(new Map()); // place → how far down it was

  useEffect(() => {
    const els = [columnRef.current, mainRef.current].filter(Boolean);
    const keep = (e) => { if (e.target === e.currentTarget) kept.current.set(placeRef.current, e.currentTarget.scrollTop); };
    els.forEach((el) => el.addEventListener('scroll', keep, { passive: true }));
    return () => els.forEach((el) => el.removeEventListener('scroll', keep));
  }, [columnRef, mainRef]);

  useLayoutEffect(() => {
    if (placeRef.current === place) return undefined;
    placeRef.current = place;
    const els = [columnRef.current, mainRef.current].filter(Boolean);
    const y = place !== 'player' && cameThrough(place) ? kept.current.get(place) ?? 0 : 0;
    const go = () => els.forEach((el) => { el.scrollTop = y; });
    const there = () => els.some((el) => Math.abs(el.scrollTop - y) < 2);
    go();
    if (!y || there() || typeof ResizeObserver === 'undefined') return undefined;
    // Not tall enough yet: again as its content arrives — unless you start scrolling yourself.
    const stop = () => {
      ro.disconnect();
      clearTimeout(timer);
      ['wheel', 'touchstart', 'keydown'].forEach((t) => window.removeEventListener(t, stop));
    };
    const ro = new ResizeObserver(() => { go(); if (there()) stop(); });
    const timer = setTimeout(stop, GIVE_UP_MS);
    for (const child of mainRef.current?.children ?? []) ro.observe(child);
    ['wheel', 'touchstart', 'keydown'].forEach((t) => window.addEventListener(t, stop, { passive: true }));
    return stop;
  }, [place, cameThrough, columnRef, mainRef]);
}
