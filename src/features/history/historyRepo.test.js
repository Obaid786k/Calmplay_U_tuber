import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '@/lib/db';
import { historyRepo } from '@/features/history/historyRepo';

const row = (i, playedAt = i * 1000) => ({ videoId: `v${i}`, title: `V ${i}`, playedAt, playCount: 1 });
const ids = (rows) => rows.map((r) => r.videoId);

describe('historyRepo.latest', () => {
  beforeEach(async () => { await db.open(); await db.history.clear(); });

  it('the videos played last, newest first — few or many — and nothing is deleted', async () => {
    // in the order of their ids "v10" comes before "v2": the time decides, not the id
    await db.history.bulkPut(Array.from({ length: 300 }, (_, i) => row(i)));
    const newest = Array.from({ length: 300 }, (_, i) => `v${299 - i}`);
    expect(ids(await historyRepo.latest(20))).toEqual(newest.slice(0, 20));
    expect(ids(await historyRepo.latest(150))).toEqual(newest.slice(0, 150));
    expect(ids(await historyRepo.latest(300))).toEqual(newest);
    expect(ids(await historyRepo.latest(10_000))).toEqual(newest);
    expect(await db.history.count()).toBe(300);
  });

  it('never more than asked, also when many were added at the same moment (a restored backup)', async () => {
    await db.history.bulkPut(Array.from({ length: 250 }, (_, i) => row(i, i < 200 ? 5000 : 9000 + i)));
    const latest = await historyRepo.latest(120);
    expect(latest).toHaveLength(120);
    expect(ids(latest).slice(0, 50)).toEqual(Array.from({ length: 50 }, (_, i) => `v${249 - i}`));
  });

  it('is empty without history', async () => {
    expect(await historyRepo.latest(8)).toEqual([]);
    expect(await historyRepo.latest(10_000)).toEqual([]);
  });
});
