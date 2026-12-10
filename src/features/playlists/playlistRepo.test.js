import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '@/lib/db';
import { playlistRepo } from '@/features/playlists/playlistRepo';
import { refreshStaleDetails } from '@/lib/freshness';
import { createBackup, restoreBackup } from '@/lib/backup';

const v = (id) => ({ id: id.padEnd(11, 'x'), title: `Video ${id}`, channelTitle: 'Ch', thumbnailUrl: '', durationSec: 60 });
const titles = async (id) => (await playlistRepo.items(id)).map((i) => i.title);

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('playlistRepo', () => {
  it('creates with videos, skips repeats and keeps the order', async () => {
    const { id, added } = await playlistRepo.create('  Focus   music ', [v('a'), v('b'), v('a')]);
    expect(added).toBe(2);
    expect((await playlistRepo.get(id)).name).toBe('Focus music');
    const r = await playlistRepo.addVideos(id, [v('b'), v('c')]);
    expect(r).toMatchObject({ added: 1, duplicates: 1, full: false });
    expect(await titles(id)).toEqual(['Video a', 'Video b', 'Video c']);
  });

  it('removes videos with undo, reorders, renames', async () => {
    const { id } = await playlistRepo.create('Mix', [v('a'), v('b'), v('c')]);
    const removed = await playlistRepo.removeVideos(id, [v('b').id]);
    expect(await titles(id)).toEqual(['Video a', 'Video c']);
    await playlistRepo.restoreItems(removed);
    expect(await titles(id)).toEqual(['Video a', 'Video b', 'Video c']);
    const items = await playlistRepo.items(id);
    await playlistRepo.reorder(id, [items[2].id, items[0].id, items[1].id]);
    expect(await titles(id)).toEqual(['Video c', 'Video a', 'Video b']);
    await playlistRepo.rename(id, 'Evening');
    expect((await playlistRepo.get(id)).name).toBe('Evening');
    await playlistRepo.rename(id, '   ');
    expect((await playlistRepo.get(id)).name).toBe('Evening'); // an empty name is ignored
  });

  it('deletes a playlist with its videos, and undo brings both back', async () => {
    const { id } = await playlistRepo.create('Gone', [v('a'), v('b')]);
    const other = await playlistRepo.create('Stays', [v('a')]);
    const removed = await playlistRepo.remove(id);
    expect(await playlistRepo.get(id)).toBeUndefined();
    expect(await db.playlistItems.count()).toBe(1);
    await playlistRepo.restore(removed);
    expect(await titles(id)).toEqual(['Video a', 'Video b']);
    expect(await titles(other.id)).toEqual(['Video a']);
  });

  it('knows which playlists already have the videos, and summarizes them', async () => {
    const one = await playlistRepo.create('One', [v('a'), v('b')]);
    const two = await playlistRepo.create('Two', [v('b')]);
    const has = await playlistRepo.containing([v('a').id, v('b').id]);
    expect(has.get(one.id)).toBe(2);
    expect(has.get(two.id)).toBe(1);
    const sums = await playlistRepo.summaries();
    expect(sums.find((p) => p.id === one.id)).toMatchObject({ count: 2, totalSec: 120 });
  });

  it("refreshes the videos' YouTube details like history (30-day policy)", async () => {
    const { id } = await playlistRepo.create('Old', [v('a')]);
    const [item] = await playlistRepo.items(id);
    const now = Date.now();
    await db.playlistItems.update(item.id, { detailsAt: now - 26 * 86_400_000 });
    const r = await refreshStaleDetails({ now, fetchVideos: async () => ({ items: [{ ...v('a'), title: 'Fresh title' }], notFound: [] }) });
    expect(r.refreshed).toBe(1);
    expect(await titles(id)).toEqual(['Fresh title']);
  });

  it('is backed up, and merging a backup adds videos without repeats', async () => {
    const { id } = await playlistRepo.create('Trip', [v('a'), v('b')]);
    const backup = await createBackup();
    await playlistRepo.removeVideos(id, [v('b').id]);
    await playlistRepo.addVideos(id, [v('c')]);
    await restoreBackup(backup, 'merge');
    expect(await titles(id)).toEqual(['Video a', 'Video c', 'Video b']);
    await restoreBackup(backup, 'replace');
    expect(await titles(id)).toEqual(['Video a', 'Video b']);
  });
});
