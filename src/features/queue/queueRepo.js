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

// The queue row on screen as "Playing" (set by the player). It's always the top row, and "Play
// next" puts new rows right under it.
let playingRowId = null;

export const queueRepo = {
  /** The player tells the queue which row is playing (null = none). */
  setPlaying(id) {
    playingRowId = id ?? null;
    if (id == null) return Promise.resolve();
    // The playing video is always the TOP row, the rest below it in the order they'll play: a row
    // played from the middle comes up, and the rows that were above it (already played, or skipped
    // past) go to the end — exactly where "Next" would have reached them anyway (it wraps), so the
    // order things play in doesn't change. The playing row keeps its own position number.
    return db.transaction('rw', db.queue, async () => {
      const rows = await db.queue.orderBy('position').toArray();
      const i = rows.findIndex((r) => r.id === id);
      if (i <= 0) return;
      const last = rows[rows.length - 1].position;
      await Promise.all(rows.slice(0, i).map((r, k) => db.queue.update(r.id, { position: last + 1 + k })));
    }).catch(() => {});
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
   * Add videos. Where:
   *   default — at the end; a video that's already queued stays where it is (a duplicate).
   *   `next` ("Play next", the default setting) — at the TOP: right under the playing row, or at
   *     the very top when nothing from the queue is playing. The newest add is always the next to
   *     play, wherever it was added from; a batch keeps its own order. A video that's already
   *     queued moves up there instead of being doubled.
   *   `atStart` — the very top, above the playing row too.
   * @returns {Promise<{ added:number, moved:number, duplicates:number, full:boolean, next:boolean }>}
   * added counts the moved ones too; next = they went to the top to play next
   */
  async addMany(videos, { atStart = false, next = false } = {}) {
    const top = atStart || next;
    return db.transaction('rw', db.queue, async () => {
      const rows = await db.queue.orderBy('position').toArray();
      const byVideo = new Map(rows.map((r) => [r.videoId, r]));
      const seen = new Set();
      let duplicates = 0;
      const items = []; // in the order given: { video } new, or { row } already queued (moves up)
      let fresh = 0;
      for (const v of videos) {
        if (seen.has(v.id)) { duplicates += 1; continue; }
        seen.add(v.id);
        const have = byVideo.get(v.id);
        if (have) {
          if (top && have.id !== playingRowId) items.push({ row: have }); else duplicates += 1;
          continue;
        }
        fresh += 1;
        items.push({ video: v });
      }
      // Room for new rows (moving one up needs none).
      let room = Math.max(0, MAX_QUEUE - rows.length);
      const kept = items.filter((it) => it.row || (room > 0 && (room -= 1, true)));
      const accepted = kept.filter((it) => it.video).length;
      const moved = kept.length - accepted;
      const full = fresh > accepted;
      if (!kept.length) return { added: 0, moved: 0, duplicates, full, next: false };

      if (!top) {
        const base = rows.length ? rows[rows.length - 1].position + 1 : 0;
        await db.queue.bulkAdd(kept.map((it, i) => toRow(it.video, base + i)));
        return { added: accepted, moved: 0, duplicates, full, next: false };
      }

      // Top: number every row again, with these in the gap under the playing row (or at 0).
      const lifted = new Set(kept.filter((it) => it.row).map((it) => it.row.id));
      const rest = rows.filter((r) => !lifted.has(r.id));
      const at = atStart ? 0 : rest.findIndex((r) => r.id === playingRowId) + 1; // none playing → 0
      const order = [...rest.slice(0, at), ...kept, ...rest.slice(at)];
      const adds = [];
      await Promise.all(order.map((it, i) => {
        const row = it.row ?? (it.video ? null : it);
        if (it.video) { adds.push(toRow(it.video, i)); return null; }
        return row.position !== i ? db.queue.update(row.id, { position: i }) : null;
      }));
      if (adds.length) await db.queue.bulkAdd(adds);
      return { added: kept.length, moved, duplicates, full, next: true };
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
