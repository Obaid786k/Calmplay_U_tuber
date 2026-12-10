import { describe, it, expect } from 'vitest';
import { buildMix, hashSeed } from '@/features/mix/mix';

const now = Date.UTC(2026, 11, 11);
const DAY = 86_400_000;
const h = (id, extra = {}) => ({ videoId: id, title: `T ${id}`, channelTitle: 'Other', thumbnailUrl: '', durationSec: 100, playedAt: now - 3 * DAY, playCount: 1, embeddable: true, ...extra });

describe('buildMix', () => {
  it('leaves out what is playing, queued, blocked or just played, and says why each one is there', () => {
    const history = [
      h('cur'), h('queued'), h('blocked', { embeddable: false }), h('gone', { title: 'YouTube video' }),
      h('same', { channelTitle: 'Lofi' }), h('fav', { playCount: 6 }), h('old', { playedAt: now - 40 * DAY }), h('fresh', { playedAt: now - HOURS(1) }),
    ];
    const mix = buildMix({ history, excludeIds: ['queued'], current: { id: 'cur', channelTitle: 'Lofi' }, now, seed: 7 });
    const ids = mix.map((m) => m.video.id);
    expect(ids).not.toContain('cur');
    expect(ids).not.toContain('queued');
    expect(ids).not.toContain('blocked');
    expect(ids).not.toContain('gone');
    expect(ids[0]).toBe('same'); // the channel you're watching wins
    expect(ids.at(-1)).toBe('fresh'); // just played sinks to the bottom
    const why = Object.fromEntries(mix.map((m) => [m.video.id, m.reason]));
    expect(why.same).toBe('More from Lofi');
    expect(why.fav).toBe("You've played it 6×");
    expect(why.old).toBe("Haven't played in a while");
  });

  it('adds playlist videos, keeps the same mix for the same seed, and caps each channel', () => {
    const history = Array.from({ length: 6 }, (_, i) => h(`c${i}`, { channelTitle: 'One' }));
    const playlistItems = [{ videoId: 'pl1', playlistId: 'p', title: 'From list', channelTitle: 'Two', embeddable: true }];
    const args = { history, playlistItems, playlistNames: new Map([['p', 'Evening']]), now, seed: hashSeed('x') };
    const a = buildMix(args);
    expect(a.map((m) => m.video.id)).toEqual(buildMix(args).map((m) => m.video.id));
    expect(a.filter((m) => m.video.channelTitle === 'One')).toHaveLength(3);
    expect(a.find((m) => m.video.id === 'pl1').reason).toBe('In Evening · not played yet');
  });
});

function HOURS(n) { return n * 3_600_000; }
