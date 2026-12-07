import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback } from 'react';
import { db } from '@/lib/db';
import { DEFAULT_SETTINGS, THEME_STORAGE_KEY } from '@/config/app';

export const settingsRepo = {
  async get(key) {
    const row = await db.settings.get(key);
    return row ? row.value : DEFAULT_SETTINGS[key];
  },
  async set(key, value) {
    await db.settings.put({ key, value });
    // The theme is mirrored to localStorage so index.html can apply it before first paint.
    if (key === 'theme') {
      try { localStorage.setItem(THEME_STORAGE_KEY, value); } catch { /* storage blocked */ }
    }
  },
};

/** Read every setting at once (live, across tabs). Falls back to defaults while loading. */
export function useSettings() {
  const rows = useLiveQuery(() => db.settings.toArray(), [], null);
  const values = { ...DEFAULT_SETTINGS };
  if (rows) for (const r of rows) values[r.key] = r.value;
  return { settings: values, loaded: rows !== null };
}

/** [value, setValue] for one setting. */
export function useSetting(key) {
  const row = useLiveQuery(() => db.settings.get(key), [key]);
  const value = row ? row.value : DEFAULT_SETTINGS[key];
  const setValue = useCallback((v) => settingsRepo.set(key, typeof v === 'function' ? v(value) : v), [key, value]);
  return [value, setValue];
}
