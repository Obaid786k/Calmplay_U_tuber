import { useEffect, useRef } from 'react';
import { FOCUS_ARM_MS, FOCUS_IDLE_MS } from '@/config/app';

/**
 * Cinema mode (T): when the mouse rests, the cinema bars above and below the video fade out and
 * the cursor hides — only the video stays. Any mouse movement brings them back; then the cycle
 * starts again.
 *
 * States on <html data-chrome>:  (none) shown · "armed" · "idle"
 * Mouse movement over the video goes to YouTube's iframe, never to us, so "armed" first makes the
 * iframe ignore the mouse (CSS) for a moment: if the mouse is still moving, the very next move
 * reaches the page and we stay "shown"; if not, we go "idle" and hide the controls. While armed
 * or idle, a click on the video is still a click on the video: it plays / pauses.
 */
export function useFocusChrome(focusMode, togglePlay) {
  const toggleRef = useRef(togglePlay);
  toggleRef.current = togglePlay;

  useEffect(() => {
    const root = document.documentElement;
    if (!focusMode) { delete root.dataset.chrome; delete root.dataset.cinema; return undefined; }
    root.dataset.cinema = ''; // the theatre look (index.css, "Cinema mode")

    let state = 'shown';
    let idleTimer = 0;
    let armTimer = 0;
    const set = (next) => {
      state = next;
      if (next === 'shown') delete root.dataset.chrome; else root.dataset.chrome = next;
    };
    const schedule = () => {
      clearTimeout(idleTimer);
      clearTimeout(armTimer);
      idleTimer = setTimeout(() => {
        set('armed');
        armTimer = setTimeout(() => set('idle'), FOCUS_ARM_MS);
      }, FOCUS_IDLE_MS);
    };
    const wake = () => {
      if (state !== 'shown') set('shown');
      schedule();
    };
    const onPointerDown = (e) => {
      // The video frame was ignoring the mouse: this click was meant for the video.
      if (state !== 'shown' && e.target?.closest?.('[data-stage]')) toggleRef.current?.();
      wake();
    };

    set('shown');
    schedule();
    window.addEventListener('pointermove', wake, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      clearTimeout(idleTimer);
      clearTimeout(armTimer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', onPointerDown, true);
      delete root.dataset.chrome;
      delete root.dataset.cinema;
    };
  }, [focusMode]);
}
