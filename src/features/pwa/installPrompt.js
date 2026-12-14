import { useSyncExternalStore } from 'react';

// Capture the install prompt as early as possible — it can fire before React mounts.
let deferred = null;
let installed = typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches;
let installedElsewhere = false; // installed, but this is a normal browser tab
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installed = true;
    emit();
  });
  // Edge / Chrome can tell a normal tab that the app is already installed (manifest
  // related_applications → this same web app), so we stop offering to install it.
  navigator.getInstalledRelatedApps?.()
    .then((apps) => { if (apps?.length) { installedElsewhere = true; emit(); } })
    .catch(() => {});
}

/** Running as the installed app (its own window / home-screen icon), not a browser tab. */
export const isStandalone = () => typeof window !== 'undefined'
  && (!!window.matchMedia?.('(display-mode: standalone)').matches || window.navigator?.standalone === true);

const ua = () => (typeof navigator === 'undefined' ? '' : navigator.userAgent);
// iPadOS 13+ reports itself as a Mac, so also check for a touch screen.
const isIos = () => (/iphone|ipad|ipod/i.test(ua()) && !window.MSStream)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isFirefox = () => /firefox|fxios/i.test(ua());

/** Which install help applies: Edge and Chrome each put their own install button elsewhere. */
export const browserName = () => (/Edg\//.test(ua()) ? 'edge' : /Chrome\//.test(ua()) ? 'chrome' : 'other');

/**
 * installed  — running as the installed app, or the browser says it's installed
 * available  — the browser handed us its install prompt: one click installs
 * manual     — installable, but the browser hasn't offered its prompt (it often doesn't: after
 *              a dismissal, by its own timing rules…) → we explain where its install button is
 * ios        — Safari: Share → Add to Home Screen
 * unsupported — this browser can't install web apps (e.g. Firefox)
 */
function snapshot() {
  if (installed || installedElsewhere) return 'installed';
  if (deferred) return 'available';
  if (typeof navigator !== 'undefined' && isIos()) return 'ios';
  if (typeof navigator === 'undefined' || isFirefox() || !('serviceWorker' in navigator)) return 'unsupported';
  return 'manual';
}

export function useInstallState() {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    snapshot,
    () => 'unsupported',
  );
}

export async function promptInstall() {
  if (!deferred) return false;
  deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  emit();
  return outcome === 'accepted';
}
