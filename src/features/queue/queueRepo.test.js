import { describe, it, expect, beforeEach } from 'vitest';
import { db, pruneExpiredData } from '@/lib/db';
import { queueRepo } from '@/features/queue/queueRepo';
import { historyRepo } from '@/features/history/historyRepo';
import { refreshStaleDetails } from '@/lib/freshness';
import { MAX_QUEUE } from '@/config/app';
import { createBackup, restoreBackup, validateBackup } from '@/lib/backup';
import { endsAtFrom } from '@/features/player/usePlaybackClock';

const v = (id) => ({ id: id.padEnd(11, 'x'), title: `Video ${id}`, thumbnailUrl: '', durationSec: 60 });

beforeEach(async () => {
  queueRepo.setPlaying(null);
  await db.settings.clear();
  await db.queue.clear();
  await db.history.clear();
  await db.searches.clear();
});

describe('queueRepo', () => {
  it('adds, de-duplicates and keeps order', async () => {
    const r1 = await queueRepo.addMany([v('a'), v('b')]);
    const r2 = await queueRepo.addMany([v('b'), v('c')]);
    expect(r1.added).toBe(2);
    expect(r2).toMatchObject({ added: 1, duplicates: 1 });
    expect((await queueRepo.all()).map((r) => r.title)).toEqual(['Video a', 'Video b', 'Video c']);
  });

  it('restoreOrder undoes a shuffle, keeping rows added since at the end', async () => {
    await queueRepo.addMany([v('a'), v('b'), v('c'), v('d')]);
    const before = (await queueRepo.all()).map((r) => r.id);
    await queueRepo.shuffle();
    await queueRepo.remove(before[1]);          // b removed after the shuffle
    await queueRepo.addMany([v('e')]);           // e added after the shuffle
    await queueRepo.restoreOrder(before);
    expect((await queueRepo.all()).map((r) => r.title)).toEqual(['Video a', 'Video c', 'Video d', 'Video e']);
  });

  it('reorder rewrites positions', async () => {
    await queueRepo.addMany([v('a'), v('b'), v('c')]);
    const rows = await queueRepo.all();
    await queueRepo.reorder([rows[2].id, rows[0].id, rows[1].id]);
    expect((await queueRepo.all()).map((r) => r.title)).toEqual(['Video c', 'Video a', 'Video b']);
  });

  it('addMany atStart puts items on top', async () => {
    await queueRepo.addMany([v('a'), v('b')]);
    await queueRepo.addMany([v('z')], { atStart: true });
    expect((await queueRepo.all()).map((r) => r.title)).toEqual(['Video z', 'Video a', 'Video b']);
  });

  it('pushToEnd supports loop without duplicates', async () => {
    await queueRepo.addMany([v('a')]);
    await queueRepo.pushToEnd(v('b'));
    await queueRepo.pushToEnd(v('b'));
    expect((await queueRepo.all()).map((r) => r.title)).toEqual(['Video a', 'Video b']);
  });

  it('clear + restore is a working undo', async () => {
    await queueRepo.addMany([v('a'), v('b')]);
    const removed = await queueRepo.clear();
    expect(await db.queue.count()).toBe(0);
    await queueRepo.restore(removed);
    expect(await db.queue.count()).toBe(2);
  });
});

describe('historyRepo', () => {
  it('upsert keeps one row per video and counts plays', async () => {
    await historyRepo.upsert(v('a'));
    await historyRepo.upsert(v('a'));
    const rows = await historyRepo.all();
    expect(rows).toHaveLength(1);
    expect(rows[0].playCount).toBe(2);
  });
});

describe('pruneExpiredData', () => {
  it('keeps history and the queue (until you delete them), drops searches older than 30 days', async () => {
    const now = Date.now();
    const old = now - 400 * 86_400_000;
    await db.history.bulkPut([{ videoId: 'old', playedAt: old }, { videoId: 'new', playedAt: now }]);
    await db.queue.add({ videoId: 'oldqueue', position: 0, addedAt: old });
    await db.searches.bulkPut([{ q: 'old search', at: now - 31 * 86_400_000 }, { q: 'new search', at: now }]);
    await pruneExpiredData(now);
    expect((await db.history.toArray()).map((r) => r.videoId).sort()).toEqual(['new', 'old']);
    expect(await db.queue.count()).toBe(1);
    expect((await db.searches.toArray()).map((r) => r.q)).toEqual(['new search']);
  });
});

describe('queue limit', () => {
  it(`holds at most ${MAX_QUEUE} videos and says when it's full`, async () => {
    const many = Array.from({ length: MAX_QUEUE + 5 }, (_, i) => v(`m${i}`));
    const r = await queueRepo.addMany(many);
    expect(r).toMatchObject({ added: MAX_QUEUE, full: true });
    expect(await db.queue.count()).toBe(MAX_QUEUE);
    expect((await queueRepo.addMany([v('extra')])).added).toBe(0);
  });
});

describe('refreshStaleDetails (YouTube details: refreshed, never your data deleted)', () => {
  const DAY = 86_400_000;
  const now = Date.now();
  const row = (id, ageDays, extra = {}) => ({ videoId: id.padEnd(11, 'x'), title: `Old title ${id}`, channelTitle: 'Old channel', thumbnailUrl: 't', playedAt: now - ageDays * DAY, playCount: 3, ...extra });
  const fresh = (id) => ({ id: id.padEnd(11, 'x'), title: `New title ${id}`, channelTitle: 'New channel', thumbnailUrl: 'n', durationSec: 99 });

  it('refreshes rows older than 25 days, marks removed videos, and leaves new rows alone', async () => {
    await db.history.bulkPut([row('a', 26), row('gone', 40), row('new', 2)]);
    await db.queue.add({ ...row('a', 0), position: 0, addedAt: now - 27 * DAY, detailsAt: now - 27 * DAY });
    const asked = [];
    const r = await refreshStaleDetails({
      now,
      fetchVideos: async (ids) => { asked.push(...ids); return { items: [fresh('a')], notFound: ['gone'.padEnd(11, 'x')] }; },
    });
    expect(asked.sort()).toEqual(['axxxxxxxxxx', 'gonexxxxxxx']); // 'new' wasn't due
    const h = Object.fromEntries((await db.history.toArray()).map((x) => [x.videoId, x]));
    expect(h.axxxxxxxxxx).toMatchObject({ title: 'New title a', channelTitle: 'New channel', playCount: 3, detailsAt: now });
    expect(h.gonexxxxxxx).toMatchObject({ title: 'YouTube video', channelTitle: '', embeddable: false, removedFromYouTube: true, playCount: 3 });
    expect(h.newxxxxxxxx.title).toBe('Old title new');
    expect((await db.queue.toArray())[0].title).toBe('New title a');
    expect(r).toMatchObject({ refreshed: 2, gone: 1 });
  });

  it("offline for over 30 days: the row stays, its YouTube details don't", async () => {
    await db.history.bulkPut([row('b', 31), row('c', 27)]);
    await refreshStaleDetails({ now, fetchVideos: async () => { throw new Error('offline'); } });
    const h = Object.fromEntries((await db.history.toArray()).map((x) => [x.videoId, x]));
    expect(h.bxxxxxxxxxx).toMatchObject({ title: 'YouTube video', channelTitle: '', detailsExpired: true, playCount: 3 });
    expect(h.cxxxxxxxxxx.title).toBe('Old title c'); // still inside 30 days: kept, tried again later
    // back online later: filled in again
    await refreshStaleDetails({ now, fetchVideos: async () => ({ items: [fresh('b'), fresh('c')] }) });
    const after = Object.fromEntries((await db.history.toArray()).map((x) => [x.videoId, x]));
    expect(after.bxxxxxxxxxx).toMatchObject({ title: 'New title b', detailsExpired: false });
  });
});

describe('play next (the top of the queue)', () => {
  const titles = async () => (await queueRepo.all()).map((r) => r.title);

  it('puts added videos right under the playing one — the newest on top, a batch in its order', async () => {
    await queueRepo.addMany([v('a'), v('b'), v('c')]);
    const [a] = await queueRepo.all();
    queueRepo.setPlaying(a.id);
    const r1 = await queueRepo.addMany([v('x')], { next: true });
    await queueRepo.addMany([v('y'), v('z')], { next: true });
    expect(r1.next).toBe(true);
    expect(await titles()).toEqual(['Video a', 'Video y', 'Video z', 'Video x', 'Video b', 'Video c']);
  });

  it('with nothing playing from the queue, adds at the very top', async () => {
    await queueRepo.addMany([v('a'), v('b')]);
    const r = await queueRepo.addMany([v('x')], { next: true });
    expect(r.next).toBe(true);
    expect(await titles()).toEqual(['Video x', 'Video a', 'Video b']);
  });

  it('a row played from the middle comes to the top; the rows above it go to the end (same play order)', async () => {
    await queueRepo.addMany([v('a'), v('b'), v('c'), v('d')]);
    const c = (await queueRepo.all())[2];
    await queueRepo.setPlaying(c.id);
    expect(await titles()).toEqual(['Video c', 'Video d', 'Video a', 'Video b']);
    await queueRepo.addMany([v('x')], { next: true });
    expect(await titles()).toEqual(['Video c', 'Video x', 'Video d', 'Video a', 'Video b']);
    expect((await queueRepo.nextAfter((await queueRepo.get(c.id)).position)).title).toBe('Video x');
  });

  it('a video already in the queue moves up instead of being doubled; the playing one stays', async () => {
    await queueRepo.addMany([v('a'), v('b'), v('c')]);
    const [a] = await queueRepo.all();
    queueRepo.setPlaying(a.id);
    const r = await queueRepo.addMany([v('c')], { next: true });
    expect(r).toMatchObject({ added: 1, moved: 1, duplicates: 0, next: true });
    expect(await titles()).toEqual(['Video a', 'Video c', 'Video b']);
    const again = await queueRepo.addMany([v('a')], { next: true });
    expect(again).toMatchObject({ added: 0, duplicates: 1 });
    expect(await titles()).toEqual(['Video a', 'Video c', 'Video b']);
  });

  it('a full queue still takes the moves, and as many new ones as fit', async () => {
    await queueRepo.addMany(Array.from({ length: MAX_QUEUE }, (_, i) => v(`q${i}`)));
    const r = await queueRepo.addMany([v('new'), v('q9')], { next: true });
    expect(r).toMatchObject({ added: 1, moved: 1, full: true });
    expect((await titles())[0]).toBe('Video q9');
  });
});

describe('backup & restore', () => {
  it('backs up every table and restores into an empty device', async () => {
    await queueRepo.addMany([v('a'), v('b')]);
    await historyRepo.upsert({ ...v('h'), title: 'History h' });
    await db.settings.put({ key: 'theme', value: 'paper' });
    const backup = await createBackup();
    expect(backup.format).toBe('calmplay-backup');
    expect(Object.keys(backup.data)).toEqual(expect.arrayContaining(['history', 'queue', 'settings', 'searches']));

    await Promise.all(db.tables.map((t) => t.clear()));
    const r = await restoreBackup(JSON.parse(JSON.stringify(backup)), 'replace');
    expect(r).toMatchObject({ history: 1, queue: 2 });
    expect((await queueRepo.all()).map((q) => q.title)).toEqual(['Video a', 'Video b']);
    expect((await db.settings.get('theme')).value).toBe('paper');
  });

  it('merge keeps what is here, adds what is new and never doubles the queue', async () => {
    await queueRepo.addMany([v('a'), v('b')]);
    const backup = await createBackup();
    await queueRepo.clear();
    await queueRepo.addMany([v('b'), v('c')]);
    const r = await restoreBackup(backup, 'merge');
    expect(r.queue).toBe(1);
    expect((await queueRepo.all()).map((q) => q.title)).toEqual(['Video b', 'Video c', 'Video a']);
  });

  it('refuses files that are not Calmplay backups', () => {
    expect(() => validateBackup({ hello: 1 })).toThrow(/isn't a Calmplay backup/);
    expect(() => validateBackup({ format: 'calmplay-backup', version: 99, data: {} })).toThrow(/newer/);
  });
});

describe('ends at', () => {
  it('follows the playback speed', () => {
    const now = 1_000_000;
    expect(endsAtFrom({ position: 40, duration: 100, rate: 1 }, now)).toEqual({ endsAt: now + 60_000, leftSec: 60 });
    expect(endsAtFrom({ position: 40, duration: 100, rate: 2 }, now)).toEqual({ endsAt: now + 30_000, leftSec: 30 });
    expect(endsAtFrom({ position: 0, duration: 0, rate: 1 }, now)).toBeNull();
    expect(endsAtFrom(null, now)).toBeNull();
  });
});
