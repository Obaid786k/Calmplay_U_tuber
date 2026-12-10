import { db } from '@/lib/db';
import { detailsOf } from '@/lib/freshness';
import { MAX_PLAYLIST_ITEMS, MAX_PLAYLISTS } from '@/config/app';

/*
  Your own playlists, kept on this device (like History: until you delete them).
    playlists      { id, name, createdAt, updatedAt }
    playlistItems  { id, playlistId, position, videoId, …YouTube details, addedAt, detailsAt }
  A video is in a playlist at most once. YouTube details in items are refreshed like History's
  (lib/freshness.js).
*/

const newId = () => (globalThis.crypto?.randomUUID?.() ?? `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

export const cleanName = (name) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);

/** A video → a playlist item row. */
function toItem(playlistId, video, position, now) {
  return {
    playlistId,
    position,
    videoId: video.id,
    ...detailsOf(video),
    unresolved: !!video.unresolved,
    addedAt: now,
    detailsAt: video.unresolved ? 0 : now,
  };
}

/** Item row → the VideoSummary shape the player and the queue use. */
export function itemToVideo(item) {
  return {
    id: item.videoId,
    title: item.title,
    channelId: item.channelId,
    channelTitle: item.channelTitle,
    thumbnailUrl: item.thumbnailUrl,
    durationSec: item.durationSec,
    liveStatus: item.liveStatus,
    embeddable: item.embeddable,
    unresolved: item.unresolved,
  };
}

const itemsOf = (playlistId) => db.playlistItems.where('[playlistId+position]').between([playlistId, -Infinity], [playlistId, Infinity]).toArray();

export const playlistRepo = {
  /** Newest-changed first. */
  all: () => db.playlists.orderBy('updatedAt').reverse().toArray(),

  get: (id) => db.playlists.get(id),

  items: itemsOf,

  /**
   * @returns {Promise<{ id: string, added: number }>} the new playlist (with the videos, if any)
   * @throws when you already have MAX_PLAYLISTS
   */
  async create(name, videos = []) {
    const now = Date.now();
    const id = newId();
    await db.transaction('rw', db.playlists, db.playlistItems, async () => {
      if ((await db.playlists.count()) >= MAX_PLAYLISTS) throw new Error(`You can have up to ${MAX_PLAYLISTS} playlists.`);
      await db.playlists.add({ id, name: cleanName(name) || 'Untitled playlist', createdAt: now, updatedAt: now });
    });
    const { added } = videos.length ? await this.addVideos(id, videos) : { added: 0 };
    return { id, added };
  },

  async rename(id, name) {
    const n = cleanName(name);
    if (!n) return;
    await db.playlists.update(id, { name: n, updatedAt: Date.now() });
  },

  /** Delete a playlist and its items. @returns what was removed, for Undo */
  async remove(id) {
    return db.transaction('rw', db.playlists, db.playlistItems, async () => {
      const playlist = await db.playlists.get(id);
      const items = await itemsOf(id);
      await db.playlistItems.where('playlistId').equals(id).delete();
      await db.playlists.delete(id);
      return { playlist, items };
    });
  },

  /** Undo remove(). */
  async restore({ playlist, items }) {
    if (!playlist) return;
    await db.transaction('rw', db.playlists, db.playlistItems, async () => {
      await db.playlists.put(playlist);
      await db.playlistItems.bulkPut(items);
    });
  },

  /**
   * Add videos at the end, skipping ones already in it.
   * @returns {Promise<{ added:number, duplicates:number, full:boolean }>}
   */
  async addVideos(id, videos) {
    return db.transaction('rw', db.playlists, db.playlistItems, async () => {
      const items = await itemsOf(id);
      const have = new Set(items.map((i) => i.videoId));
      let duplicates = 0;
      const fresh = [];
      for (const v of videos) {
        if (!v?.id) continue;
        if (have.has(v.id)) { duplicates += 1; continue; }
        have.add(v.id);
        fresh.push(v);
      }
      const accepted = fresh.slice(0, Math.max(0, MAX_PLAYLIST_ITEMS - items.length));
      const now = Date.now();
      const base = items.length ? items[items.length - 1].position + 1 : 0;
      if (accepted.length) {
        await db.playlistItems.bulkAdd(accepted.map((v, i) => toItem(id, v, base + i, now)));
        await db.playlists.update(id, { updatedAt: now });
      }
      return { added: accepted.length, duplicates, full: fresh.length > accepted.length };
    });
  },

  /** Remove these videos from the playlist. @returns the removed items, for Undo */
  async removeVideos(id, videoIds) {
    const ids = new Set(videoIds);
    return db.transaction('rw', db.playlists, db.playlistItems, async () => {
      const removed = (await itemsOf(id)).filter((i) => ids.has(i.videoId));
      await db.playlistItems.bulkDelete(removed.map((i) => i.id));
      if (removed.length) await db.playlists.update(id, { updatedAt: Date.now() });
      return removed;
    });
  },

  /** Undo removeVideos() (items come back in their old places). */
  async restoreItems(items) {
    if (items?.length) await db.playlistItems.bulkPut(items);
  },

  /** New order of the playlist's items (item ids). */
  async reorder(id, orderedItemIds) {
    await db.transaction('rw', db.playlists, db.playlistItems, async () => {
      await Promise.all(orderedItemIds.map((itemId, i) => db.playlistItems.update(itemId, { position: i })));
      await db.playlists.update(id, { updatedAt: Date.now() });
    });
  },

  /** For each playlist: how many of these videos it already has. @returns Map<playlistId, number> */
  async containing(videoIds) {
    const counts = new Map();
    if (!videoIds.length) return counts;
    const rows = await db.playlistItems.where('videoId').anyOf(videoIds).toArray();
    for (const r of rows) counts.set(r.playlistId, (counts.get(r.playlistId) ?? 0) + 1);
    return counts;
  },

  /** Every playlist with its count, length and first few thumbnails (for the Library grid). */
  async summaries() {
    const [lists, items] = await Promise.all([this.all(), db.playlistItems.toArray()]);
    const by = new Map(lists.map((p) => [p.id, []]));
    for (const it of items) by.get(it.playlistId)?.push(it);
    return lists.map((p) => {
      const its = by.get(p.id).sort((a, b) => a.position - b.position);
      return {
        ...p,
        count: its.length,
        totalSec: its.reduce((s, i) => s + (i.durationSec || 0), 0),
        thumbs: its.slice(0, 4).map((i) => ({ videoId: i.videoId, url: i.thumbnailUrl })),
      };
    });
  },
};
