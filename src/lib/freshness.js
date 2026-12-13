import { db } from '@/lib/db';
import { fetchVideoDetails } from '@/lib/videoDetails';
import { thumbnailUrl } from '@/lib/youtubeUrl';
import { DETAILS_MAX_AGE_DAYS, DETAILS_REFRESH_AFTER_DAYS } from '@/config/app';

/*
  History, the queue, your playlists and notes stay on this device until you delete them. What may NOT stay for ever are
  YouTube's details about a video (title, channel name, thumbnail…): YouTube's developer policy
  lets an app keep those for 30 days, then they must be refreshed or deleted. So, a few times a
  day (AppEffects → DataUpkeep):

    · rows whose details are 25+ days old get fresh details from our API (50 per request);
    · a video YouTube says is gone is kept, shown as "YouTube video" and marked unplayable;
    · a row we couldn't refresh before day 30 (offline for weeks, API down) keeps its video and
      its place, but shows "YouTube video" until a later run refreshes it.

  The video id and your own data (when you played it, how often, the queue order, your notes) never
  expire. The Stats watch log keeps no YouTube details at all.
*/

const DAY = 86_400_000;
const PER_REQUEST = 50;   // the API's limit for /videos?ids=
const MAX_PER_RUN = 200;  // the rest waits for the next run (a few hours later)

/** When the row's YouTube details were last fetched. Older rows: when it was played / queued. */
export const detailsAt = (row) => row.detailsAt ?? row.playedAt ?? row.addedAt ?? 0;

/** The YouTube details of a video, as the history, queue and playlist tables store them. */
export function detailsOf(video) {
  return {
    title: video.title,
    channelId: video.channelId ?? '',
    channelTitle: video.channelTitle ?? '',
    thumbnailUrl: video.thumbnailUrl || thumbnailUrl(video.id),
    durationSec: video.durationSec ?? 0,
    liveStatus: video.liveStatus ?? 'none',
    embeddable: video.embeddable !== false,
  };
}

/** No YouTube details left, only what the id gives us. */
const blank = (videoId) => ({ title: 'YouTube video', channelId: '', channelTitle: '', thumbnailUrl: thumbnailUrl(videoId) });

/**
 * One upkeep run. Safe to call often; does nothing when everything is fresh.
 * @param {{ now?: number, fetchVideos?: (ids: string[]) => Promise<{ items: object[], notFound?: string[] }> }} [opts]
 * @returns {Promise<{ refreshed: number, gone: number, blanked: number }>} rows changed
 */
export async function refreshStaleDetails({ now = Date.now(), fetchVideos = fetchVideoDetails } = {}) {
  const refreshBefore = now - DETAILS_REFRESH_AFTER_DAYS * DAY;
  const expireBefore = now - DETAILS_MAX_AGE_DAYS * DAY;
  const [history, queue, items, notes] = await Promise.all([db.history.toArray(), db.queue.toArray(), db.playlistItems.toArray(), db.notes.toArray()]);
  const stale = [...history, ...queue, ...items, ...notes].filter((r) => detailsAt(r) < refreshBefore);
  const result = { refreshed: 0, gone: 0, blanked: 0 };
  if (!stale.length) return result;

  // Ask the API, oldest first.
  stale.sort((a, b) => detailsAt(a) - detailsAt(b));
  const ids = [...new Set(stale.map((r) => r.videoId))].slice(0, MAX_PER_RUN);
  const fresh = new Map();
  const gone = new Set();
  for (let i = 0; i < ids.length; i += PER_REQUEST) {
    const chunk = ids.slice(i, i + PER_REQUEST);
    try {
      const res = await fetchVideos(chunk);
      for (const v of res.items ?? []) fresh.set(v.id, v);
      for (const id of res.notFound ?? []) gone.add(id);
    } catch {
      // Offline or the API is resting: these rows are tried again next run.
    }
  }

  await db.transaction('rw', db.history, db.queue, db.playlistItems, db.notes, async () => {
    for (const [table, rows] of [[db.history, history], [db.queue, queue], [db.playlistItems, items], [db.notes, notes]]) {
      for (const row of rows) {
        const key = table === db.history ? row.videoId : row.id;
        const v = fresh.get(row.videoId);
        if (v) {
          await table.update(key, { ...detailsOf(v), detailsAt: now, detailsExpired: false, unresolved: false });
          result.refreshed += 1;
        } else if (gone.has(row.videoId)) {
          await table.update(key, { ...blank(row.videoId), embeddable: false, detailsAt: now, detailsExpired: false, unresolved: false, removedFromYouTube: true });
          result.gone += 1;
        } else if (detailsAt(row) < expireBefore && !row.detailsExpired) {
          // Not refreshed in time: drop the details, keep the video. (The queue shows these as
          // "being looked up" and fills them in as soon as the API answers again.)
          await table.update(key, { ...blank(row.videoId), detailsExpired: true, ...(table !== db.history ? { unresolved: true } : {}) });
          result.blanked += 1;
        }
      }
    }
  });
  return result;
}
