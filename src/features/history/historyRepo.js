import { db } from '@/lib/db';

/** Details we only have as a placeholder (pasted offline, or expired) are refreshed on the next upkeep run. */
const hasRealDetails = (video) => !video.unresolved && video.title && video.title !== 'YouTube video';

export const historyRepo = {
  all: () => db.history.orderBy('playedAt').reverse().toArray(),

  /** The `n` videos played last, newest first — without reading the rest, however many there are. */
  async latest(n) {
    if (n <= 100) return db.history.orderBy('playedAt').reverse().limit(n).toArray();
    // Many: reading backwards goes row by row in some browsers. Find where the latest n begin, and
    // read from there in one go.
    const older = (await db.history.count()) - n;
    const first = older > 0 ? await db.history.orderBy('playedAt').offset(older).first() : null;
    const rows = await (first ? db.history.where('playedAt').aboveOrEqual(first.playedAt) : db.history).toArray();
    return rows.sort((a, b) => b.playedAt - a.playedAt).slice(0, n);
  },

  /** One row per video; playing again bumps playedAt and playCount. */
  async upsert(video) {
    await db.transaction('rw', db.history, async () => {
      const prev = await db.history.get(video.id);
      await db.history.put({
        videoId: video.id,
        title: video.title,
        channelId: video.channelId ?? '',
        channelTitle: video.channelTitle ?? '',
        thumbnailUrl: video.thumbnailUrl,
        durationSec: video.durationSec ?? 0,
        liveStatus: video.liveStatus ?? 'none',
        embeddable: video.embeddable !== false,
        playedAt: Date.now(),
        playCount: (prev?.playCount ?? 0) + 1,
        detailsAt: hasRealDetails(video) ? Date.now() : 0, // see lib/freshness.js
        detailsExpired: false,
      });
    });
  },

  /** Keep the snapshot fresh when better details arrive after playback started. */
  async refresh(video) {
    const prev = await db.history.get(video.id);
    if (!prev) return;
    await db.history.update(video.id, {
      title: video.title, channelTitle: video.channelTitle ?? prev.channelTitle,
      thumbnailUrl: video.thumbnailUrl ?? prev.thumbnailUrl, durationSec: video.durationSec ?? prev.durationSec,
      ...(hasRealDetails(video) ? { detailsAt: Date.now(), detailsExpired: false } : {}),
    });
  },

  async remove(videoId) {
    const row = await db.history.get(videoId);
    if (row) await db.history.delete(videoId);
    return row ? [row] : [];
  },

  /** Remove several videos (multi-select). @returns the removed rows, for Undo */
  async removeMany(videoIds) {
    return db.transaction('rw', db.history, async () => {
      const rows = (await db.history.bulkGet(videoIds)).filter(Boolean);
      await db.history.bulkDelete(rows.map((r) => r.videoId));
      return rows;
    });
  },

  async clear() {
    const rows = await db.history.toArray();
    await db.history.clear();
    return rows;
  },

  async restore(rows) {
    if (rows?.length) await db.history.bulkPut(rows);
  },

  countSince: (ts) => db.history.where('playedAt').aboveOrEqual(ts).count(),

  /**
   * Newest row played before `beforeTs` (or the newest overall when null) whose video is not
   * in `excludeIds` — lets "Previous" step further back through history on each press.
   * @param {number|null} beforeTs
   * @param {Set<string>} excludeIds
   */
  async latestBefore(beforeTs, excludeIds = new Set()) {
    const coll = beforeTs == null ? db.history.orderBy('playedAt') : db.history.where('playedAt').below(beforeTs);
    return (await coll.reverse().filter((r) => !excludeIds.has(r.videoId)).first()) ?? null;
  },
};

export function historyRowToVideo(row) {
  return {
    id: row.videoId,
    title: row.title,
    channelId: row.channelId,
    channelTitle: row.channelTitle,
    thumbnailUrl: row.thumbnailUrl,
    durationSec: row.durationSec,
    liveStatus: row.liveStatus,
    embeddable: row.embeddable,
  };
}
