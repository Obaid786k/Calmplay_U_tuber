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
    detailsAt: video.unresolved ? 0 : Date.now(), // see lib/freshness.js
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

// The queue row on screen as "Playing" (set by the player). "Play next" inserts after it.
let playingRowId = null;

/**
 * Where "Play next" puts new rows: right after the playing row, and after the rows already added
 * with "Play next" since (flag upNext) — so several adds keep the order you added them in, like
 * a music app's "Play next". -1 → nothing is playing from the queue: add at the end.
 */
function upNextIndex(rows) {
  let i = rows.findIndex((r) => r.id === playingRowId);
  if (i < 0) return -1;
  while (rows[i + 1]?.upNext) i += 1;
  return i;
}

export const queueRepo = {
  /** The player tells the queue which row is playing (null = none). */
  setPlaying(id) {
    playingRowId = id ?? null;
    // A row that has started playing is no longer "waiting to play next".
    if (id != null) db.queue.where('id').equals(id).modify((r) => { if (r.upNext) r.upNext = false; }).catch(() => {});
  },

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

  /**
   * Add videos that aren't queued yet. Where: at the end (default), at the start, or with
   * `next` right after the playing video (see upNextIndex).
   * @returns {Promise<{ added:number, duplicates:number, full:boolean, next:boolean }>}
   * next = they went in to play next (false when nothing was playing, so they went at the end)
   */
  async addMany(videos, { atStart = false, next = false } = {}) {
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
      if (accepted.length === 0) return { added: 0, duplicates, full, next: false };

      const after = next ? upNextIndex(rows) : -1;
      if (atStart) {
        // Shift everything down, then insert at the top in the given order.
        await Promise.all(rows.map((r, i) => db.queue.update(r.id, { position: i + accepted.length })));
        await db.queue.bulkAdd(accepted.map((v, i) => toRow(v, i)));
      } else if (after >= 0) {
        // Number every row again, with the new ones in the gap after `after`.
        const n = accepted.length;
        await Promise.all(rows.map((r, i) => (i > after || r.position !== i
          ? db.queue.update(r.id, { position: i > after ? i + n : i })
          : null)));
        await db.queue.bulkAdd(accepted.map((v, i) => ({ ...toRow(v, after + 1 + i), upNext: true })));
      } else {
        const base = rows.length ? rows[rows.length - 1].position + 1 : 0;
        await db.queue.bulkAdd(accepted.map((v, i) => toRow(v, base + i)));
      }
      return { added: accepted.length, duplicates, full, next: after >= 0 };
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

  /** Rewrite positions 0..n-1 in the given order (n ≤ 200, simple and robust). */
  async reorder(orderedIds) {
    await db.transaction('rw', db.queue, async () => {
      await Promise.all(orderedIds.map((id, i) => db.queue.update(id, { position: i, upNext: false })));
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

  /**
   * Undo a shuffle: put the rows back in an earlier order (row ids). Rows removed since are
   * skipped; rows added since keep their place at the end.
   */
  async restoreOrder(orderedIds) {
    await db.transaction('rw', db.queue, async () => {
      const rows = await db.queue.orderBy('position').toArray();
      const have = new Set(rows.map((r) => r.id));
      const order = orderedIds.filter((id) => have.has(id));
      const placed = new Set(order);
      for (const r of rows) if (!placed.has(r.id)) order.push(r.id);
      await Promise.all(order.map((id, i) => db.queue.update(id, { position: i })));
    });
  },

  /** Remove several rows (multi-select). @returns the removed rows, for Undo */
  async removeMany(ids) {
    return db.transaction('rw', db.queue, async () => {
      const rows = (await db.queue.bulkGet(ids)).filter(Boolean);
      await db.queue.bulkDelete(rows.map((r) => r.id));
      return rows;
    });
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
          detailsAt: Date.now(), detailsExpired: false,
        });
      }));
    });
  },
};
