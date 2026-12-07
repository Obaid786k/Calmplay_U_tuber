import { describe, it, expect, beforeEach } from 'vitest';
import { db, pruneExpiredData } from '@/lib/db';
import { queueRepo } from '@/features/queue/queueRepo';
import { historyRepo } from '@/features/history/historyRepo';

const v = (id) => ({ id: id.padEnd(11, 'x'), title: `Video ${id}`, thumbnailUrl: '', durationSec: 60 });

beforeEach(async () => {
  await db.queue.clear();
  await db.history.clear();
});

describe('queueRepo', () => {
  it('adds, de-duplicates and keeps order', async () => {
    const r1 = await queueRepo.addMany([v('a'), v('b')]);
    const r2 = await queueRepo.addMany([v('b'), v('c')]);
    expect(r1.added).toBe(2);
    expect(r2).toMatchObject({ added: 1, duplicates: 1 });
    expect((await queueRepo.all()).map((r) => r.title)).toEqual(['Video a', 'Video b', 'Video c']);
  });

  it('shiftNext takes the first row atomically', async () => {
    await queueRepo.addMany([v('a'), v('b')]);
    const first = await queueRepo.shiftNext();
    expect(first.title).toBe('Video a');
    expect(await db.queue.count()).toBe(1);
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
  it('deletes rows older than 30 days, keeps newer ones', async () => {
    const now = Date.now();
    await db.history.bulkPut([
      { videoId: 'old', playedAt: now - 30 * 86_400_000 - 1000 },
      { videoId: 'new', playedAt: now - 29 * 86_400_000 },
    ]);
    await pruneExpiredData(now);
    expect((await db.history.toArray()).map((r) => r.videoId)).toEqual(['new']);
  });
});
