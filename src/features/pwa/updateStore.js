import { useSyncExternalStore } from 'react';
import { notify } from '@/lib/notify';
import { allowLeave } from '@/lib/leaveGuard';

/*
  App updates (service worker, vite-plugin-pwa "prompt" mode), in one place:
    ready      — a new version is downloaded and waiting: a dot on Settings (UpdateDot) and the
                 Update card at the top of Settings (UpdateCard) show
    checking   — a check is running (Settings → Check for updates shows it)
    checkedAt  — when the last check finished (Settings says "checked at …")
    dismissed  — not used by the app now (the old banner's "Later")
  New versions are looked for when the app starts, every 30 minutes while it's open, and when
  you come back to it — so after a deploy the dot and the card turn up on their own. Updating reloads the
  app; it never happens by itself under a playing video.
*/

let state = { supported: false, ready: false, checking: false, checkedAt: null, dismissed: false };
let registration = null;
let apply = null;
const listeners = new Set();

function set(patch) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function useUpdateState() {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    () => state,
    () => state,
  );
}

/** From UpdatePrompt (the service worker's registration and the "apply it" function). */
export function connectUpdates(reg, applyFn) {
  if (reg !== undefined) registration = reg ?? null; // undefined: only the apply function changed
  if (applyFn) apply = applyFn;
  set({ supported: !!registration });
  if (registration?.waiting && navigator.serviceWorker?.controller) set({ ready: true, dismissed: false });
}

export function setUpdateReady(ready) {
  set(ready ? { ready: true, dismissed: false } : { ready: false });
}

export function dismissUpdate() { set({ dismissed: true }); }

/** Install the waiting version and reload (Update on the banner / in Settings). */
export function applyUpdate() {
  allowLeave();
  if (apply) apply(true);
  // Safety net: if the new version doesn't take over and reload within a few seconds, reload.
  setTimeout(() => window.location.reload(), 4000);
}

/** Resolves once `sw` has finished installing (or failed), or after `ms`. */
function installed(sw, ms) {
  return new Promise((resolve) => {
    const done = () => sw.state === 'installed' || sw.state === 'activated' || sw.state === 'redundant';
    if (done()) { resolve(); return; }
    const t = setTimeout(resolve, ms);
    sw.addEventListener('statechange', () => { if (done()) { clearTimeout(t); resolve(); } });
  });
}

/**
 * Look for a new version now. `quiet` (the automatic checks): no messages, only the banner if
 * one is found. From Settings: says what happened — up to date, update ready, or couldn't check.
 * @returns {Promise<'ready'|'latest'|'error'|'unsupported'|'busy'>}
 */
export async function checkForUpdate({ quiet = false } = {}) {
  if (!registration) {
    if (!quiet) notify.info("Updates can't be checked here", { id: 'update-check', detail: 'They work on the live site and in the installed app.' });
    return 'unsupported';
  }
  if (state.ready) {
    set({ dismissed: false });
    if (!quiet) notify.info('An update is ready', { id: 'update-check', detail: 'Tap Update to get it.', action: { label: 'Update', onClick: applyUpdate } });
    return 'ready';
  }
  if (state.checking) return 'busy';
  set({ checking: true });
  try {
    await registration.update();
    const incoming = registration.installing || registration.waiting;
    if (incoming) await installed(incoming, 20_000);
  } catch {
    set({ checking: false });
    if (!quiet) notify.warning("Couldn't check for updates", { id: 'update-check', detail: 'Check your connection and try again.' });
    return 'error';
  }
  set({ checking: false, checkedAt: Date.now() });
  if (registration.waiting && navigator.serviceWorker?.controller) {
    set({ ready: true, dismissed: false });
    return 'ready';
  }
  if (!quiet) notify.success("You're on the latest version", { id: 'update-check' });
  return 'latest';
}

/** For tests. */
export function resetUpdates() {
  registration = null;
  apply = null;
  state = { supported: false, ready: false, checking: false, checkedAt: null, dismissed: false };
}
