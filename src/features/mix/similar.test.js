import { describe, it, expect } from 'vitest';
import { buildMix, rankMix } from '@/features/mix/mix';
import { wordsIn } from '@/features/mix/similar';

const now = Date.UTC(2026, 11, 24);
const DAY = 86_400_000;
let n = 0;
const v = (title, channelTitle, extra = {}) => ({ videoId: `s${(n += 1)}`, title, channelTitle, thumbnailUrl: '', durationSec: 200, playedAt: now - 3 * DAY, playCount: 1, embeddable: true, ...extra });
const playing = (title, channelTitle, extra = {}) => ({ id: 'playing', title, channelTitle, ...extra });
const top = (input, size = 50) => buildMix({ now, seed: 5, similar: true, size, fillUp: true, ...input });

const HISTORY = [
  v('Learn Python in 10 minutes', 'Code School'),
  v('Tum Hi Ho | Arijit Singh | Aashiqui 2 | Official Video', 'T-Series'),
  v('Morning yoga for beginners', 'Calm Body'),
  v('Dil Dhadakne Do title track', 'Zoya Music'),
  v('React Hooks Tutorial #4', 'Code School'),
  v('Agar Tum Saath Ho - Arijit Singh (Lyrics)', 'Lyrics Lab'),
  v('Rain sounds, 10 hours', 'Sleepy'),
  v('Kesariya - Brahmastra', 'Sony Music'),
  v('Street food in Delhi', 'Food Trip'),
  v('Cricket highlights 2024', 'Sports Hub'),
];

describe('similar videos', () => {
  it('puts the videos most like the one playing on top, says why, and lets the mix follow', () => {
    const list = top({ history: HISTORY, current: playing('Channa Mereya - Arijit Singh | Ae Dil Hai Mushkil', 'Sony Music') });
    const titles = list.map((m) => m.video.title);
    // the singer first (two words), then the same channel; one word in common comes after them
    expect(titles.slice(0, 2).every((t) => t.includes('Arijit Singh'))).toBe(true);
    expect(titles[2]).toBe('Kesariya - Brahmastra');
    expect(titles[3]).toBe('Dil Dhadakne Do title track');
    expect(list[0].reason).toBe('Similar: Arijit Singh');
    expect(list[2].reason).toBe('More from Sony Music');
    expect(list).toHaveLength(HISTORY.length); // the rest is still there, below
    expect(list.at(-1).reason).toBe('From your history');
  });

  it('follows the video: another one playing, another top', () => {
    const [first, second] = top({ history: HISTORY, current: playing('React Tutorial for beginners', 'Dev Talks') });
    expect(first.video.title).toBe('React Hooks Tutorial #4');
    expect(second.video.title).toBe('Morning yoga for beginners'); // "beginners": the weaker match
  });

  it('knows a series, and does not cap its channel at three', () => {
    const history = [...HISTORY, ...[1, 2, 3, 4, 5].map((i) => v(`Taarak Mehta Ka Ooltah Chashmah - Ep ${i}`, 'Sab TV'))];
    const list = top({ history, current: playing('Taarak Mehta Ka Ooltah Chashmah - Ep 6', 'Sab TV') });
    expect(list.slice(0, 5).every((m) => m.video.title.startsWith('Taarak'))).toBe(true);
  });

  it('a word nearly every video has decides nothing', () => {
    const history = [
      ...Array.from({ length: 12 }, (_, i) => v(`Song number ${'abcdefghijkl'[i]}x`, `Ch ${i}`)),
      v('Coldplay live song', 'Ch x'),
    ];
    const list = top({ history, current: playing('Coldplay song', 'Someone') });
    expect(list[0].video.title).toBe('Coldplay live song');
    expect(list[0].reason).toContain('Coldplay');
  });

  it('counts your playlists and what you watch on the same days', () => {
    const [a, b, c] = [v('One', 'A'), v('Two', 'B'), v('Three', 'C')];
    const playlistItems = [
      { videoId: 'playing', playlistId: 'p1', title: 'Now', channelTitle: 'N', embeddable: true },
      { videoId: a.videoId, playlistId: 'p1', title: 'One', channelTitle: 'A', embeddable: true },
    ];
    const list = top({ history: [c, b, a], playlistItems, playlistNames: new Map([['p1', 'Evening']]), current: playing('Now', 'N'), together: new Map([[b.videoId, 4]]) });
    const why = Object.fromEntries(list.map((m) => [m.video.title, m.reason]));
    expect(why).toEqual({ One: 'Also in Evening', Two: 'Often watched with this', Three: 'From your history' });
    expect(list.at(-1).video.title).toBe('Three');
  });

  it('what you heard in the last hours steps back behind an equal one, and "New mix" keeps the similar ones on top', () => {
    const history = [...HISTORY, v('Arijit Singh live', 'X', { playedAt: now - 3_600_000 }), v('Arijit Singh live', 'Y')];
    const args = { history, current: playing('Arijit Singh live', 'Z') };
    expect(top(args)[0].video.channelTitle).toBe('Y');
    const { alike } = rankMix({ ...args, similar: true, now });
    const ids = (list) => list.slice(0, alike).map((m) => m.video.id);
    expect(ids(top({ ...args, shuffled: true, seed: 9 })).sort()).toEqual(ids(top(args)).sort());
  });

  it('two channel names with a word in common are not alike; a title that names the channel is', () => {
    const history = [...HISTORY, v('Best of Arijit Singh, live in Mumbai', 'Concerts')];
    const list = top({ history, current: playing('Kalank', 'Zee Music') });
    expect(list.some((m) => m.reason.startsWith('Similar'))).toBe(false);
    expect(top({ history, current: playing('Phir Le Aaya Dil', 'Arijit Singh') })[0].reason).toBe('Similar: Arijit Singh');
  });

  it('nothing like it, or a video whose details are not here yet: the usual mix', () => {
    expect(rankMix({ history: HISTORY, similar: true, now, current: playing('Zzz qqq', 'Nobody') }).alike).toBe(0);
    expect(rankMix({ history: HISTORY, similar: true, now, current: playing('YouTube video', '', { unresolved: true }) }).alike).toBe(0);
    expect(rankMix({ history: HISTORY, similar: true, now, current: null }).alike).toBe(0);
  });
});

describe('wordsIn', () => {
  it('compares Hindi, accents, plurals and fancy letters; drops what says nothing', () => {
    expect([...wordsIn('तुम ही हो का नया गाना').keys()]).toEqual(['तुम', 'ही', 'हो', 'नया', 'गाना']);
    expect([...wordsIn('Beyoncé – Songs (Official Video) [HD] 2024 𝗟𝗶𝘃𝗲').keys()]).toEqual(['beyonce', 'song', 'live']);
    expect([...wordsIn('The Best of the 90s').keys()]).toEqual(['90s']);
    expect(wordsIn(undefined).size).toBe(0);
  });
});
