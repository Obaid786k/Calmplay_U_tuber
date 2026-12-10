import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '@/lib/db';
import { watchRepo, dayKey } from '@/features/stats/watchLog';
import { RANGES, buildStats, formatWatch, minuteTicks, rangeDays } from '@/features/stats/stats';
import { createBackup, restoreBackup } from '@/lib/backup';

const NOW = new Date(2026, 11, 11, 15, 0).getTime(); // Fri 11 Dec 2026, 3 pm local
const day = (back) => { const d = new Date(NOW); d.setDate(d.getDate() - back); return dayKey(d.getTime()); };
const row = (back, videoId, seconds, plays = 1, channelId = 'UCa') => ({ key: `${day(back)}|${videoId}`, day: day(back), videoId, channelId, seconds, plays });
const [WEEK, , QUARTER] = RANGES;

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('stats', () => {
  it('formats watch time and picks clean axis ticks', () => {
    expect([0, 30, 60, 2520, 3600, 3900, 7170].map(formatWatch)).toEqual(['0 min', '< 1 min', '1 min', '42 min', '1h', '1h 05m', '2h']);
    expect(minuteTicks(42 * 60)).toEqual({ ticks: [0, 15, 30, 45], top: 45 * 60 });
    expect(minuteTicks(150 * 60).ticks).toEqual([0, 60, 120, 180]);
    expect(rangeDays(7, NOW)).toEqual([day(6), day(5), day(4), day(3), day(2), day(1), day(0)]);
  });

  it('totals a range, compares it with the one before, ranks channels and videos, counts the streak', () => {
    const rows = [
      row(0, 'v1', 1200, 2), row(1, 'v1', 600), row(1, 'v2', 1800, 1, 'UCb'), row(2, 'v3', 30, 1, 'UCb'),
      row(3, 'v2', 900, 1, 'UCb'), // streak: today, yesterday, 3 days ago… day 2 has < 1 min → streak 2
      row(9, 'v1', 1000), row(20, 'v9', 5000), // before the range / far back
    ];
    const names = { UCa: 'Alpha', UCb: 'Beta' };
    const s = buildStats({ rows, range: WEEK, now: NOW, lookup: { video: (id) => (id === 'v1' ? { id, title: 'One' } : undefined), channel: (id) => names[id] } });
    expect(s.total).toBe(1200 + 600 + 1800 + 30 + 900);
    expect(s.prevTotal).toBe(1000);
    expect(s.change).toBeCloseTo((4530 - 1000) / 1000);
    expect(s.videos).toBe(3);
    expect(s.plays).toBe(6);
    expect(s.activeDays).toBe(3);
    expect(s.streak).toBe(2);
    expect(s.since).toBe(day(20));
    expect(s.bars).toHaveLength(7);
    expect(s.bars[6]).toEqual({ day: day(0), seconds: 1200 });
    expect(s.peak).toBe(2400);
    expect(s.topChannels.map((c) => [c.name, c.seconds])).toEqual([['Beta', 2730], ['Alpha', 1800]]);
    expect(s.topVideos.map((v) => v.videoId)).toEqual(['v1', 'v2', 'v3']);
    expect(s.topVideos[0].video).toEqual({ id: 'v1', title: 'One' });

    const q = buildStats({ rows, range: QUARTER, now: NOW });
    expect(q.bars).toHaveLength(13);
    expect(q.bars[12].to).toBe(day(0));
    expect(q.total).toBe(4530 + 1000 + 5000);
  });

  it('logs watch time per day and video; a backup merge keeps the larger count', async () => {
    await watchRepo.add({ videoId: 'v1', channelId: 'UCa', plays: 1, at: NOW });
    await watchRepo.add({ videoId: 'v1', seconds: 14.6, at: NOW });
    await watchRepo.add({ videoId: 'v1', seconds: 15, at: NOW });
    await watchRepo.add({ videoId: 'v1', seconds: 0, at: NOW }); // nothing to add
    expect(await db.watch.get(`${day(0)}|v1`)).toEqual({ key: `${day(0)}|v1`, day: day(0), videoId: 'v1', channelId: 'UCa', seconds: 30, plays: 1 });

    const backup = await createBackup();
    await watchRepo.add({ videoId: 'v1', seconds: 60, at: NOW });
    await restoreBackup(backup, 'merge'); // same watching, not more
    expect((await db.watch.get(`${day(0)}|v1`)).seconds).toBe(90);
    await db.watch.clear();
    await restoreBackup(backup, 'merge');
    expect((await db.watch.get(`${day(0)}|v1`)).seconds).toBe(30);
  });
});
