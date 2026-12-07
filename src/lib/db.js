import Dexie from 'dexie';
import { RETENTION_DAYS } from '@/config/app';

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

/** Delete anything older than RETENTION_DAYS. Safe to call often. */
export async function pruneExpiredData(now = Date.now()) {
  const cutoff = now - RETENTION_DAYS * 86_400_000;
  await db.transaction('rw', db.history, db.queue, db.searches, async () => {
    await db.history.where('playedAt').below(cutoff).delete();
    await db.queue.where('addedAt').below(cutoff).delete();
    await db.searches.where('at').below(cutoff).delete();
  });
}

export async function deleteAllData() {
  await db.transaction('rw', db.history, db.queue, db.settings, db.searches, async () => {
    await Promise.all([db.history.clear(), db.queue.clear(), db.settings.clear(), db.searches.clear()]);
  });
  try {
    localStorage.clear();
  } catch {
    /* storage may be blocked; nothing else to clear */
  }
}
