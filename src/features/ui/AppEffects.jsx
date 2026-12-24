import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSettings, useSetting } from '@/features/settings/settingsRepo';
import { useAddLinks } from '@/features/link-input/useAddLinks';
import { db, pruneExpiredData, protectStorage } from '@/lib/db';
import { refreshStaleDetails } from '@/lib/freshness';
import { PRUNE_EVERY_MS, THEME_STORAGE_KEY } from '@/config/app';
import { notify } from '@/lib/notify';
import { SHARED_TEXT } from '@/features/ui/shareTarget';
import { looksLikeLink } from '@/lib/youtubeUrl';
import { LinkIcon } from '@/components/icons';
import { useUi } from '@/features/ui/UiProvider';
import { usePlayer } from '@/features/player/PlayerProvider';
import { leaveAllowed } from '@/lib/leaveGuard';
import { isStandalone } from '@/features/pwa/installPrompt';

/**
 * Applies the theme and motion setting to <html>.
 * Cinema mode is a dark room in every theme: while it's on, the app wears the dark theme (menus,
 * tooltips, toasts, focus rings all match the room), and your theme comes back when you leave.
 * A layout effect, so the switch lands in the same frame as cinema mode (and inside its fade out).
 */
export function ThemeSync() {
  const { settings } = useSettings();
  const { focusMode } = useUi();
  const { theme, reduceMotion } = settings;
  useLayoutEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      const chosen = theme === 'system' ? (mq.matches ? 'light' : 'dark') : theme;
      root.dataset.theme = focusMode ? 'dark' : chosen;
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', getComputedStyle(root).getPropertyValue('--panel').trim() || '#0F131A');
    };
    apply();
    try { localStorage.setItem(THEME_STORAGE_KEY, theme); } catch { /* storage blocked */ }
    if (theme !== 'system') return undefined;
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme, focusMode]);
  useEffect(() => {
    if (reduceMotion === 'on') document.documentElement.dataset.motion = 'reduce';
    else delete document.documentElement.dataset.motion;
  }, [reduceMotion]);
  return null;
}

/** Leftovers of older versions in the settings table. */
async function cleanUpOldSettings() {
  try {
    const name = await db.settings.get('displayName');
    if (name?.value === 'Crockcroch') await db.settings.delete('displayName'); // old default name
    await db.settings.delete('leftRail');                                       // setting removed
    await db.settings.delete('cinemaLiveLight');                                // live light removed
  } catch { /* database unavailable */ }
}

/**
 * Keeps the data on this device healthy — history and the queue are kept until you delete them:
 *  · asks the browser to protect Calmplay's storage from automatic clean-up (once);
 *  · drops recent searches older than 30 days;
 *  · refreshes YouTube details older than 25 days (lib/freshness.js).
 * At start, every 6 hours, when the tab comes back and when the connection returns.
 */
export function DataUpkeep() {
  useEffect(() => {
    let running = false;
    const run = async () => {
      if (running) return;
      running = true;
      try {
        await pruneExpiredData();
        if (navigator.onLine !== false) await refreshStaleDetails();
      } catch { /* try again next time */ } finally { running = false; }
    };
    protectStorage();
    cleanUpOldSettings();
    run();
    const id = setInterval(run, PRUNE_EVERY_MS);
    const onVis = () => { if (document.visibilityState === 'visible') run(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', run);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('online', run);
    };
  }, []);
  return null;
}

/**
 * "Share → Calmplay" (phones, the installed app; Android): the shared video plays right away —
 * also when something else was playing (that one stays in the queue).
 *  · The app wasn't open: it opens at /?url=&text=&title= (manifest share_target) — read once at
 *    startup (shareTarget.js), then the address bar is cleaned.
 *  · The app was open: where the browser supports it (manifest launch_handler: focus-existing),
 *    the open app gets the link through window.launchQueue — no reload, nothing interrupted.
 *    Elsewhere the browser reloads it at that address, which is the case above.
 * Only the YouTube links of the share count: apps also send the video's title, and its words are
 * not "links that couldn't be added".
 */
export function ShareHandler() {
  const addLinks = useAddLinks();
  const addRef = useRef(addLinks);
  addRef.current = addLinks;
  const done = useRef(false);

  useEffect(() => {
    if (done.current) return;
    done.current = true;
    const initial = window.location.search;
    if (SHARED_TEXT) {
      window.history.replaceState(window.history.state, '', '/');
      playShared(addRef.current, SHARED_TEXT);
    }
    // Launches while the app is open (and, on some browsers, this first launch once more).
    window.launchQueue?.setConsumer?.((params) => {
      if (!params?.targetURL) return;
      let url;
      try { url = new URL(params.targetURL); } catch { return; }
      if (url.search && url.search === initial && SHARED_TEXT) return; // the launch read above
      const q = url.searchParams;
      const text = [q.get('url'), q.get('text'), q.get('title')].filter(Boolean).join(' ');
      if (text) playShared(addRef.current, text);
    });
  }, []);
  return null;
}

function playShared(addLinks, text) {
  const links = String(text).split(/\s+/).filter((t) => /youtu\.?be/i.test(t)).join(' ');
  if (!links) { notify.info("That share didn't include a video link", { id: 'share' }); return; }
  addLinks(links, 'play').then((r) => {
    if (!r.ok && r.message) notify.info("That share didn't include a video link", { id: 'share' });
  });
}

/** Typing somewhere: a paste there is meant for that box, not for the queue. */
function isEditable(el) {
  if (!el || el === document.body) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag !== 'INPUT') return false;
  return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'file', 'color'].includes(el.type);
}

/** The text a drag carries: a dragged link gives text/uri-list, selected text gives text/plain. */
function draggedText(dt) {
  const uris = (dt.getData('text/uri-list') || '').split(/\r?\n/).filter((l) => l && !l.startsWith('#'));
  return uris.length ? uris.join('\n') : dt.getData('text/plain') || '';
}

const carriesText = (dt) => !!dt && [...(dt.types || [])].some((t) => t === 'text/uri-list' || t === 'text/plain');

/**
 * YouTube links from anywhere:
 *  · Ctrl/Cmd + V anywhere in the app (outside a text box) — plays it, or adds it to the queue
 *    while something plays (same as pasting in the top bar);
 *  · drag a link (from the address bar, another tab, a chat…) and drop it anywhere on the app.
 */
export function LinkCatcher() {
  const addLinks = useAddLinks();
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const take = (text) => {
      addLinks(text, 'auto').then((r) => {
        if (!r.ok && r.message) notify.info(r.message, { id: 'link-catch' });
      });
    };

    const onPaste = (e) => {
      if (e.defaultPrevented || isEditable(e.target) || isEditable(document.activeElement)) return;
      const text = e.clipboardData?.getData('text') || '';
      if (!text.trim()) return;
      e.preventDefault();
      if (looksLikeLink(text)) take(text);
      else notify.info("That doesn't look like a YouTube link", { id: 'link-catch' });
    };

    // Drags that start inside the app (a thumbnail, a link) are not "links to add".
    let inside = false;
    let hideTimer = 0;
    const onDragStart = () => { inside = true; };
    const onDragEnd = () => { inside = false; };
    const onDragOver = (e) => {
      if (inside || !carriesText(e.dataTransfer)) return;
      e.preventDefault(); // allows the drop
      e.dataTransfer.dropEffect = 'copy';
      setDragging(true);
      // No reliable "drag left the window" event: hide when dragover stops coming.
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => setDragging(false), 160);
    };
    const onDrop = (e) => {
      if (inside || !carriesText(e.dataTransfer)) return;
      e.preventDefault();
      clearTimeout(hideTimer);
      setDragging(false);
      const text = draggedText(e.dataTransfer);
      if (looksLikeLink(text)) take(text);
      else notify.info("That doesn't look like a YouTube link", { id: 'link-catch' });
    };

    document.addEventListener('paste', onPaste);
    document.addEventListener('dragstart', onDragStart);
    document.addEventListener('dragend', onDragEnd);
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('drop', onDrop);
    return () => {
      clearTimeout(hideTimer);
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('dragstart', onDragStart);
      document.removeEventListener('dragend', onDragEnd);
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('drop', onDrop);
    };
  }, [addLinks]);

  if (!dragging) return null;
  // Covers the video too, so a drop over the YouTube frame still reaches the app.
  return (
    <div className="drop-veil" aria-hidden="true">
      <div className="drop-card">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary-soft-ink"><LinkIcon size={24} /></span>
        <div className="text-base font-bold text-ink">Drop to add</div>
        <div className="text-[13px] text-ink-muted">YouTube video or playlist links</div>
      </div>
    </div>
  );
}

// The watch-time log behind Stats (features/stats/watchLog.js).
export { WatchLogger } from '@/features/stats/watchLog';

/**
 * "Reload / leave this page?" — the browser's own confirm while a video is on. Off unless you
 * switch it on (Settings → App → Ask before reloading), and only in the installed app: in a
 * browser tab it never asks. The app's own reloads (Update, Reload after a crash) never ask
 * (see lib/leaveGuard), and neither does a hidden app (e.g. a video shared to it from another app).
 */
export function LeaveGuard() {
  const { current } = usePlayer();
  const [wanted] = useSetting('confirmBeforeReload');
  const on = !!current && !!wanted && isStandalone();
  useEffect(() => {
    if (!on) return undefined;
    const onBeforeUnload = (e) => {
      if (leaveAllowed() || document.visibilityState === 'hidden') return;
      e.preventDefault();
      e.returnValue = ''; // older browsers need this to show the box
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [on]);
  return null;
}

/**
 * Pull to refresh (installed app): the phone's "pull down from the top to reload". Off by
 * default — scrolling back up a list or the queue must never reload the app by accident.
 * Settings → App → Pull down to refresh turns it back on. In a browser tab the browser decides.
 */
export function PullToRefresh() {
  const [wanted] = useSetting('pullToRefresh');
  const off = isStandalone() && !wanted;
  useEffect(() => {
    const root = document.documentElement;
    if (off) root.dataset.ptr = 'off'; else delete root.dataset.ptr;
    return () => { delete root.dataset.ptr; };
  }, [off]);
  return null;
}
