import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchVideoDetails } from '@/lib/videoDetails';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => { vi.unstubAllGlobals(); });

describe('fetchVideoDetails', () => {
  it('uses our API when there is one', async () => {
    const fetch = vi.fn(async () => json(200, { items: [{ id: 'aaaaaaaaaaa', title: 'From the API' }], notFound: [] }));
    vi.stubGlobal('fetch', fetch);
    const res = await fetchVideoDetails(['aaaaaaaaaaa']);
    expect(res.items[0].title).toBe('From the API');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('no API (404): titles from YouTube oEmbed, row by row; refused → "YouTube video"; unreachable → left out', async () => {
    const fetch = vi.fn(async (u) => {
      const url = String(u);
      if (url.includes('/api/v1/')) return json(404, { error: { code: '404', message: 'The page could not be found' } });
      if (url.includes('aaaaaaaaaaa')) return json(200, { title: 'Lofi beats', author_name: 'Calm channel' });
      if (url.includes('bbbbbbbbbbb')) return new Response('Not Found', { status: 404 });
      throw new TypeError('Failed to fetch'); // ccccccccccc: offline
    });
    vi.stubGlobal('fetch', fetch);
    const seen = [];
    const res = await fetchVideoDetails(['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc'], { onItems: (items) => seen.push(...items.map((v) => v.id)) });
    const byId = Object.fromEntries(res.items.map((v) => [v.id, v]));
    expect(byId.aaaaaaaaaaa).toMatchObject({ title: 'Lofi beats', channelTitle: 'Calm channel', thumbnailUrl: expect.stringContaining('aaaaaaaaaaa') });
    expect(byId.bbbbbbbbbbb.title).toBe('YouTube video');
    expect(byId.ccccccccccc).toBeUndefined();
    expect(seen.sort()).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb']);
    expect(fetch.mock.calls.some(([u]) => String(u).startsWith('https://www.youtube.com/oembed?'))).toBe(true);
  });

  it('other API failures are passed on (no oEmbed: the API is there, just not answering)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Bad gateway', { status: 502 })));
    await expect(fetchVideoDetails(['aaaaaaaaaaa'])).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' });
  });
});
