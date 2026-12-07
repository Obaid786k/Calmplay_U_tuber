import { describe, it, expect } from 'vitest';
import { parseYouTubeInput, extractVideos, parseTime, watchUrl } from '@/lib/youtubeUrl';

const ID = 'M7lc1UVf-VE';

describe('parseYouTubeInput', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${ID}`, ID, 0],
    [`https://www.youtube.com/watch?feature=share&v=${ID}&list=PL123`, ID, 0],
    [`https://youtu.be/${ID}?t=90`, ID, 90],
    [`https://m.youtube.com/watch?v=${ID}`, ID, 0],
    [`https://music.youtube.com/watch?v=${ID}`, ID, 0],
    [`https://www.youtube.com/shorts/${ID}`, ID, 0],
    [`https://www.youtube.com/embed/${ID}?start=45`, ID, 45],
    [`https://www.youtube.com/live/${ID}`, ID, 0],
    [`https://www.youtube-nocookie.com/embed/${ID}`, ID, 0],
    [`HTTPS://WWW.YOUTUBE.COM/watch?v=${ID}`, ID, 0],
    [`youtube.com/watch?v=${ID}&t=1h2m3s`, ID, 3723],
    [ID, ID, 0],
  ])('parses %s', (input, id, start) => {
    expect(parseYouTubeInput(input)).toEqual({ videoId: id, startSeconds: start });
  });

  it.each([
    `https://evil.com/watch?v=${ID}`,
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/watch?v=waytoolongvideoid',
    'https://youtu.be/bad$chars!!',
    'hello world',
    '',
  ])('rejects %s', (input) => {
    expect(parseYouTubeInput(input)).toBeNull();
  });
});

describe('parseTime', () => {
  it('handles seconds and h/m/s forms', () => {
    expect(parseTime('90')).toBe(90);
    expect(parseTime('2m')).toBe(120);
    expect(parseTime('1h2m3s')).toBe(3723);
    expect(parseTime('nonsense')).toBe(0);
    expect(parseTime(null)).toBe(0);
  });
});

describe('extractVideos', () => {
  it('splits, de-duplicates and counts', () => {
    const r = extractVideos(`https://youtu.be/${ID}, ${ID}\nhttps://www.youtube.com/playlist?list=PL1 nope bHQqvYy5KYo`);
    expect(r.items.map((i) => i.videoId)).toEqual([ID, 'bHQqvYy5KYo']);
    expect(r.playlists).toBe(1);
    expect(r.invalid).toBe(1);
    expect(r.truncated).toBe(false);
  });

  it('caps at 25 links', () => {
    const ids = Array.from({ length: 30 }, (_, i) => `abcdefghi${String(i).padStart(2, '0')}`);
    const r = extractVideos(ids.join(' '));
    expect(r.items).toHaveLength(25);
    expect(r.truncated).toBe(true);
  });

  it('handles empty input', () => {
    expect(extractVideos('')).toEqual({ items: [], invalid: 0, playlists: 0, truncated: false });
  });
});

it('builds clean watch urls', () => {
  expect(watchUrl(ID)).toBe(`https://www.youtube.com/watch?v=${ID}`);
  expect(watchUrl(ID, 61.4)).toBe(`https://www.youtube.com/watch?v=${ID}&t=61s`);
});
