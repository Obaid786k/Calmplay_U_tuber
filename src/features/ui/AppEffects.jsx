import { useEffect, useRef } from 'react';
import { useSettings } from '@/features/settings/settingsRepo';
import { useAddLinks } from '@/features/link-input/useAddLinks';
import { pruneExpiredData } from '@/lib/db';
import { PRUNE_EVERY_MS, THEME_STORAGE_KEY } from '@/config/app';
import { notify } from '@/lib/notify';
import { SHARED_TEXT } from '@/features/ui/shareTarget';

/** Applies the theme and motion setting to <html>. */
export function ThemeSync() {
  const { settings } = useSettings();
  const { theme, reduceMotion } = settings;
  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      root.dataset.theme = theme === 'system' ? (mq.matches ? 'light' : 'dark') : theme;
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', getComputedStyle(root).getPropertyValue('--panel').trim() || '#0F131A');
    };
    apply();
    try { localStorage.setItem(THEME_STORAGE_KEY, theme); } catch { /* storage blocked */ }
    if (theme !== 'system') return undefined;
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => {
    if (reduceMotion === 'on') document.documentElement.dataset.motion = 'reduce';
    else delete document.documentElement.dataset.motion;
  }, [reduceMotion]);
  return null;
}

/** Deletes data older than 30 days: at start, every 6 hours, and when the tab comes back. */
export function RetentionPruner() {
  useEffect(() => {
    pruneExpiredData();
    const id = setInterval(pruneExpiredData, PRUNE_EVERY_MS);
    const onVis = () => { if (document.visibilityState === 'visible') pruneExpiredData(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  }, []);
  return null;
}

/** Installed-app share target: "Share → Calmplay" lands here as ?title=&text=&url=. */
export function ShareHandler() {
  const addLinks = useAddLinks();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !SHARED_TEXT) return;
    done.current = true;
    window.history.replaceState(null, '', '/');
    addLinks(SHARED_TEXT, 'auto').then((r) => {
      if (!r.ok && r.message) notify.info("That share didn't include a video link", { id: 'share' });
    });
  }, [addLinks]);
  return null;
}
