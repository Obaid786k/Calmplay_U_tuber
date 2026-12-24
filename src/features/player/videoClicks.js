import { VIDEO_MENU_HOLD_MS } from '@/config/app';

/*
  Clicks and taps INSIDE YouTube's frame. It's another site's page: we can't see what was clicked,
  or that its ⚙ menu is open — only that a click went in there (PlayerProvider notices the keyboard
  focus going into the frame).

  Two of our helpers take the mouse / finger away from the frame while a video plays: the resting
  mouse (useFocusChrome) and the swipe layer on touch screens (PlayerStage → VideoSwipe). With the
  ⚙ menu open that took the click meant for "Quality" too. So after a click that may have opened a
  menu (`menu`) they keep their hands off for a while, and every further click starts the wait again.

  On touch the first tap only shows YouTube's controls; a tap soon after it can be ⚙, CC, …
*/
const CONTROLS_MS = 4000; // YouTube's controls stay about this long after a tap

const listeners = new Set();
let last = -Infinity;
let menuUntil = -Infinity;

const touchScreen = () => !!window.matchMedia?.('(pointer: coarse)').matches;

/** A click / tap went into the video frame. */
export function reportVideoClick(touch = touchScreen()) {
  const now = performance.now();
  const menu = !touch || now - last < CONTROLS_MS || now < menuUntil;
  last = now;
  if (menu) menuUntil = now + VIDEO_MENU_HOLD_MS;
  listeners.forEach((fn) => fn({ menu }));
}

/** @param {(click: { menu: boolean }) => void} fn @returns {() => void} stop listening */
export function onVideoClick(fn) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
