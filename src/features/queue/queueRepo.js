import { db } from '@/lib/db';
import { MAX_QUEUE } from '@/config/app';

/** Turn a video into a queue row snapshot. */
function toRow(video, position, startSeconds = 0) {
  return {
    position,
    videoId: video.id,
    title: video.title,
    channelId: video.channelId ?? '',
    channelTitle: video.channelTitle ?? '',
    thumbnailUrl: video.thumbnailUrl,
    durationSec: video.durationSec ?? 0,
    liveStatus: video.liveStatus ?? 'none',
    embeddable: video.embeddable !== false,
    madeForKids: !!video.madeForKids,
    unresolved: !!video.unresolved,
    startSeconds: startSeconds || video.startSeconds || 0,
    addedAt: Date.now(),
  };
}

/** Queue row → the VideoSummary shape the player uses. */
export function rowToVideo(row) {
  return {
    id: row.videoId,
    title: row.title,
    channelId: row.channelId,
    channelTitle: row.channelTitle,
    thumbnailUrl: row.thumbnailUrl,
    durationSec: row.durationSec,
    liveStatus: row.liveStatus,
    embeddable: row.embeddable,
    madeForKids: row.madeForKids,
    unresolved: row.unresolved,
    startSeconds: row.startSeconds,
  };
}

export const queueRepo = {
  all: () => db.queue.orderBy('position').toArray(),

  get: (id) => db.queue.get(id),

  findByVideoId: (videoId) => db.queue.filter((r) => r.videoId === videoId).first(),

  /**
   * "Now playing" goes on top: a video played directly (Recent, History, search, a link) is put
   * at the top of the queue — or moved there if it's already queued, never duplicated.
   * @returns {Promise<{ id:number, position:number }>} the row now on top
   */
  async putOnTop(video) {
    return db.transaction('rw', db.queue, async () => {
      const first = await db.queue.orderBy('position').first();
      const existing = await db.queue.filter((r) => r.videoId === video.id).first();
      if (existing && first && existing.id === first.id) return { id: existing.id, position: existing.position };
      const top = first ? first.position - 1 : 0;
      if (existing) {
        await db.queue.update(existing.id, { position: top });
        return { id: existing.id, position: top };
      }
      const id = await db.queue.add(toRow(video, top));
      return { id, position: top };
    });
  },

  /** A video YouTube refuses for good (removed / not embeddable): later loop laps skip it. */
  markUnplayable: (id) => db.queue.update(id, { embeddable: false }),

  /**
   * Loop queue: the row after `position` (by position), wrapping round to the first row.
   * `position` null → the first row.
   */
  async nextAfter(position) {
    if (position != null) {
      const after = await db.queue.where('position').above(position).first();
      if (after) return after;
    }
    return (await db.queue.orderBy('position').first()) ?? null;
  },

  /** @returns {Promise<{ added:number, duplicates:number, full:boolean }>} */
  async addMany(videos, { atStart = false } = {}) {
    return db.transaction('rw', db.queue, async () => {
      const rows = await db.queue.orderBy('position').toArray();
      const existing = new Set(rows.map((r) => r.videoId));
      let duplicates = 0;
      const fresh = [];
      for (const v of videos) {
        if (existing.has(v.id)) { duplicates += 1; continue; }
        existing.add(v.id);
        fresh.push(v);
      }
      const room = MAX_QUEUE - rows.length;
      const accepted = fresh.slice(0, Math.max(0, room));
      const full = fresh.length > accepted.length;
      if (accepted.length === 0) return { added: 0, duplicates, full };

      if (atStart) {
        // Shift everything down, then insert at the top in the given order.
        await Promise.all(rows.map((r, i) => db.queue.update(r.id, { position: i + accepted.length })));
        await db.queue.bulkAdd(accepted.map((v, i) => toRow(v, i)));
      } else {
        const base = rows.length ? rows[rows.length - 1].position + 1 : 0;
        await db.queue.bulkAdd(accepted.map((v, i) => toRow(v, base + i)));
      }
      return { added: accepted.length, duplicates, full };
    });
  },

  /** Add one video at the end even if it was there before (used by loop). */
  async pushToEnd(video) {
    return db.transaction('rw', db.queue, async () => {
      const already = await db.queue.filter((r) => r.videoId === video.id).first();
      if (already) return;
      const last = await db.queue.orderBy('position').last();
      await db.queue.add(toRow(video, last ? last.position + 1 : 0, 0));
    });
  },

  async remove(id) {
    const row = await db.queue.get(id);
    if (row) await db.queue.delete(id);
    return row ? [row] : [];
  },

  async takeById(id) {
    return db.transaction('rw', db.queue, async () => {
      const row = await db.queue.get(id);
      if (row) await db.queue.delete(id);
      return row ?? null;
    });
  },

  /** Read the first row, delete it, return it — atomically. */
  async shiftNext() {
    return db.transaction('rw', db.queue, async () => {
      const first = await db.queue.orderBy('position').first();
      if (first) await db.queue.delete(first.id);
      return first ?? null;
    });
  },

  /** Rewrite positions 0..n-1 in the given order (n ≤ 200, simple and robust). */
  async reorder(orderedIds) {
    await db.transaction('rw', db.queue, async () => {
      await Promise.all(orderedIds.map((id, i) => db.queue.update(id, { position: i })));
    });
  },

  /** @returns {Promise<number>} how many rows were shuffled (0 when fewer than 2) */
  async shuffle() {
    const rows = await db.queue.orderBy('position').toArray();
    if (rows.length < 2) return 0;
    const ids = rows.map((r) => r.id);
    for (let i = ids.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    await this.reorder(ids);
    return ids.length;
  },

  async clear() {
    const rows = await db.queue.toArray();
    await db.queue.clear();
    return rows;
  },

  /** Put removed rows back (Undo). */
  async restore(rows) {
    if (!rows?.length) return;
    await db.queue.bulkPut(rows);
  },

  /** Fill in metadata for rows that were added while offline. */
  async applyDetails(videosById) {
    await db.transaction('rw', db.queue, async () => {
      const rows = await db.queue.filter((r) => r.unresolved).toArray();
      await Promise.all(rows.map((r) => {
        const v = videosById[r.videoId];
        if (!v) return null;
        return db.queue.update(r.id, {
          title: v.title, channelId: v.channelId, channelTitle: v.channelTitle,
          thumbnailUrl: v.thumbnailUrl, durationSec: v.durationSec, liveStatus: v.liveStatus,
          embeddable: v.embeddable !== false, madeForKids: !!v.madeForKids, unresolved: false,
        });
      }));
    });
  },
};
