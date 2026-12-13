import { useSyncExternalStore } from 'react';
import { notify } from '@/lib/notify';

/*
  On-screen display: a small pill INSIDE the player for quick player feedback — speed, volume,
  mute, captions, repeat, autoplay — like a TV's volume bar. It lives in the player frame, so it
  also shows in full screen (where the app's toasts can't: only the full-screen element is
  visible), in cinema mode and on the mini player. Gone after a short moment; a new message
  replaces the old one at once. When no player is on screen (none playing, or the mini player is
  closed), the same message shows as a toast instead.

  Rule of thumb: about the video and nothing to undo → flashOsd. Anything else (Undo, links,
  queue, backups…) → notify.
*/

export const OSD_MS = 900;

let state = { text: null, on: false };
const listeners = new Set(); // the player's pill (PlayerStage → PlayerOsd) while a video is loaded
let timer = 0;

function set(next) {
  state = next;
  listeners.forEach((l) => l());
}

const playerOnScreen = () => {
  if (!listeners.size) return false;
  const slot = document.querySelector('[data-player-slot]');
  return !!slot && slot.dataset.mode !== 'parked';
};

/** Show a short message over the video (a toast when no player is on screen). */
export function flashOsd(text) {
  if (!playerOnScreen()) { notify.info(text, { id: 'osd' }); return; }
  clearTimeout(timer);
  set({ text, on: true });
  timer = setTimeout(() => set({ ...state, on: false }), OSD_MS); // keeps the text while it fades
}

const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
const get = () => state;

/** { text, on } — the pill's message, and whether it's showing (false = fading out). */
export function useOsd() {
  return useSyncExternalStore(subscribe, get, get);
}
