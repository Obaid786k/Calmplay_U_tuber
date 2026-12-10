import Dexie from 'dexie';
import { SEARCHES_KEEP_DAYS } from '@/config/app';

/**
 * @typedef {{ id:string, title:string, channelId?:string, channelTitle?:string, thumbnailUrl:string,
 *   durationSec?:number, publishedAt?:string, liveStatus?:'none'|'live'|'upcoming',
 *   embeddable?:boolean, madeForKids?:boolean, viewCount?:number|null, description?:string,
 *   unresolved?:boolean }} VideoSummary
 */

export const db = new Dexie('calmplay');
db.version(1).stores({
  history: '&videoId, playedAt',      // one row per video
  queue: '++id, position, addedAt',   // upcoming videos, ordered by position
  settings: '&key',                   // key/value
  searches: '&q, at',                 // recent searches
});
// v2: your own playlists (features/playlists). A playlist row + one row per video in it.
db.version(2).stores({
  playlists: '&id, updatedAt',
  playlistItems: '++id, playlistId, [playlistId+position], videoId',
});
// v3: your notes on videos (features/notes) and the watch-time log behind Stats (features/stats):
// one row per day and video — { key: 'YYYY-MM-DD|videoId', day, videoId, channelId, seconds, plays }.
// The log keeps no YouTube details (titles come from your history), so nothing in it expires.
db.version(3).stores({
  notes: '++id, videoId, createdAt, updatedAt',
  watch: '&key, day, videoId',
});

/**
 * Recent searches older than SEARCHES_KEEP_DAYS are dropped. History and the queue are NOT:
 * they stay until you delete them (their YouTube details are kept fresh by lib/freshness.js).
 * Safe to call often.
 */
export async function pruneExpiredData(now = Date.now()) {
  const cutoff = now - SEARCHES_KEEP_DAYS * 86_400_000;
  await db.searches.where('at').below(cutoff).delete();
}

/**
 * Ask the browser to keep Calmplay's data even when the disk gets full (without this it may clear
 * a site's storage on its own). Chrome / Edge decide silently — usually yes for an installed app
 * or a site you use a lot; Firefox may ask once. Safe to call again.
 * @returns {Promise<boolean>} whether the data is protected now
 */
export async function protectStorage() {
  try {
    if (!navigator.storage?.persisted) return false;
    if (await navigator.storage.persisted()) return true;
    return (await navigator.storage.persist?.()) ?? false;
  } catch {
    return false;
  }
}

/** How much this site stores on the device, and whether it's protected from clean-up. */
export async function storageInfo() {
  try {
    const [estimate, persisted] = await Promise.all([
      navigator.storage?.estimate?.() ?? null,
      navigator.storage?.persisted?.() ?? false,
    ]);
    return { usedBytes: estimate?.usage ?? null, persisted: !!persisted };
  } catch {
    return { usedBytes: null, persisted: false };
  }
}

export async function deleteAllData() {
  // Every table, including ones added in later versions (playlists, notes…).
  await db.transaction('rw', db.tables, async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
  });
  try {
    localStorage.clear();
  } catch {
    /* storage may be blocked; nothing else to clear */
  }
}
