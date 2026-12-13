import { useEffect, useRef } from 'react';
import { FOCUS_ARM_MS, FOCUS_IDLE_MS, FOCUS_RELEASE_MS } from '@/config/app';

/**
 * The mouse and the video frame, everywhere (normal view, cinema mode, full screen, mini player):
 *
 * · YouTube's own bar (the red progress line) hides by its own timer (~3 s), which we can't set.
 *   But it hides as soon as the mouse LEAVES the player. So when a mouse rests FOCUS_RELEASE_MS
 *   while a video plays, the iframe lets go of it ("armed": pointer-events: none in CSS) — to
 *   YouTube the mouse has left. The very next move reaches the page and gives it back.
 *   Mouse only: on touch screens a tap must still reach YouTube (first tap = show its controls).
 * · Cinema mode (T) also fades its logo and hides the cursor after `hideAfter` ("idle"),
 *   never while paused / ended / waiting — like every streaming player — and the room's lights
 *   come up a little (<html data-cinema-paused>).
 *
 * States on <html data-chrome>:  (none) shown · "armed" · "idle"
 * While armed or idle, a click on the video is still a click on the video: it plays / pauses —
 * except near its top / bottom edge (a mouse click), where YouTube's buttons live: that click
 * only brings its bar back, so a resting mouse never pauses by mistake. And a mouse last seen on
 * that edge isn't let go of at all, so its next click reaches YouTube's button (CC, settings…).
 *
 * @param {boolean} focusMode cinema mode on
 * @param {() => void} togglePlay
 * @param {{ hold?: boolean, hideAfter?: number }} [opts] hold = keep everything shown (not playing)
 */
export function useFocusChrome(focusMode, togglePlay, { hold = false, hideAfter = FOCUS_IDLE_MS } = {}) {
  const toggleRef = useRef(togglePlay);
  toggleRef.current = togglePlay;

  // The theatre look (index.css, "Cinema mode"). Its own effect: pausing must not restart the
  // screen's entrance animation.
  useEffect(() => {
    const root = document.documentElement;
    if (!focusMode) return undefined;
    root.dataset.cinema = '';
    return () => { delete root.dataset.cinema; };
  }, [focusMode]);

  useEffect(() => {
    const root = document.documentElement;
    const clear = () => { delete root.dataset.chrome; delete root.dataset.cinemaPaused; };
    if (hold) {
      clear();
      if (focusMode) root.dataset.cinemaPaused = '';
      return clear;
    }

    let state = 'shown';
    let idleTimer = 0;
    let armTimer = 0;
    let mouse = false; // the last pointer was a mouse
    let onBar = false; // …and it was last seen on YouTube's bar (the video's top / bottom edge)
    const set = (next) => {
      state = next;
      if (next === 'shown') delete root.dataset.chrome; else root.dataset.chrome = next;
    };
    const inFullscreen = () => !!document.fullscreenElement;
    const schedule = () => {
      clearTimeout(idleTimer);
      clearTimeout(armTimer);
      // A mouse resting on YouTube's bar keeps the frame: a click there must reach its buttons
      // (CC, settings, seek…), never be taken by us. Nothing hides while it's there.
      if (mouse && onBar) return;
      // A resting mouse: let go of it soon, in every view.
      if (mouse) armTimer = setTimeout(() => set('armed'), FOCUS_RELEASE_MS);
      // Cinema's own bars (not in full screen: only the player is on screen there).
      if (!focusMode || inFullscreen()) return;
      const hide = Math.max(500, hideAfter);
      if (mouse) {
        idleTimer = setTimeout(() => set('idle'), Math.max(hide, FOCUS_RELEASE_MS + FOCUS_ARM_MS));
      } else {
        // Touch: armed only for a moment before hiding, so a tap on the video reaches us.
        idleTimer = setTimeout(() => {
          set('armed');
          armTimer = setTimeout(() => set('idle'), FOCUS_ARM_MS);
        }, hide);
      }
    };
    const wake = (e) => {
      if (e?.pointerType) {
        mouse = e.pointerType === 'mouse';
        const stage = e.target?.closest?.('[data-stage]');
        onBar = !!stage && onYouTubeBar(e, stage);
      }
      if (state !== 'shown') set('shown');
      schedule();
    };
    // A mouse click near the video's top / bottom edge: YouTube's buttons are there.
    const onYouTubeBar = (e, stage) => {
      if (e.pointerType !== 'mouse') return false;
      const r = stage.getBoundingClientRect();
      const edge = Math.min(64, r.height * 0.2);
      return e.clientY < r.top + edge || e.clientY > r.bottom - edge;
    };
    const onPointerDown = (e) => {
      // The video frame was ignoring the mouse: this click was meant for the video.
      const stage = e.target?.closest?.('[data-stage]');
      if (state !== 'shown' && stage && !onYouTubeBar(e, stage)) toggleRef.current?.();
      wake(e);
    };
    // Keyboard users see the controls while they use them (Tab, arrows…).
    const onKey = () => wake();

    delete root.dataset.cinemaPaused;
    set('shown');
    schedule();
    const onFullscreen = () => { set('shown'); schedule(); };
    document.addEventListener('fullscreenchange', onFullscreen);
    window.addEventListener('pointermove', wake, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      clearTimeout(idleTimer);
      clearTimeout(armTimer);
      document.removeEventListener('fullscreenchange', onFullscreen);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKey, true);
      clear();
    };
  }, [focusMode, hold, hideAfter]);
}
