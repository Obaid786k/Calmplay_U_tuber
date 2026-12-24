import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { db } from '@/lib/db';
import { useMix } from '@/features/mix/useMix';

// A limit of 4 instead of 10,000: the same code, without writing 10,000 videos.
vi.mock('@/config/app', async (load) => ({ ...(await load()), MIX_HISTORY_MAX: 4 }));
vi.mock('@/features/player/PlayerProvider', () => ({ usePlayer: () => ({ current: { id: 'v9', title: 'Yoga for beginners', channelTitle: 'Calm Body' } }) }));

const DAY = 86_400_000;
const NOW = Date.now();
const row = (id, title, daysAgo, playCount = 1) => ({ videoId: id, title, channelTitle: `Channel ${id}`, thumbnailUrl: '', durationSec: 200, playedAt: NOW - daysAgo * DAY, playCount });

async function suggestions() {
  let out = null;
  function Show() { out = useMix(12, { similar: true }); return null; }
  const root = createRoot(document.createElement('div'));
  await act(async () => { root.render(<Show />); });
  await vi.waitFor(async () => { await act(async () => {}); expect(out.mix).not.toBe(null); });
  const { mix } = out;
  await act(async () => { root.unmount(); });
  return mix;
}

describe('suggestions look at the latest videos in your history', () => {
  beforeEach(async () => {
    await db.open();
    await Promise.all(db.tables.map((t) => t.clear()));
    // ids are not in the order of the dates; the oldest is the most similar to the playing one
    await db.history.bulkPut([
      row('v9', 'Yoga for beginners', 1), row('v1', 'Street food in Delhi', 2), row('v7', 'Evening yoga stretch', 3), row('v3', 'Rain sounds', 4),
      row('v0', 'Yoga for beginners part 2', 5, 6), row('v8', 'Old news', 6),
    ]);
  });

  it('older ones are not suggested, and stay in your history', async () => {
    const ids = (await suggestions()).map((m) => m.video.id);
    expect(ids[0]).toBe('v7');
    expect([...ids].sort()).toEqual(['v1', 'v3', 'v7']);
    expect(await db.history.count()).toBe(6);
  });

  it('an older one in a playlist is still suggested, and not as "not played yet"', async () => {
    await db.playlists.add({ id: 1, name: 'Morning' });
    await db.playlistItems.add({ playlistId: 1, videoId: 'v8', title: 'Old news', channelTitle: 'Channel v8', thumbnailUrl: '', durationSec: 200, position: 1 });
    const mix = await suggestions();
    expect(mix.find((m) => m.video.id === 'v8')?.reason).toBe('In Morning');
    expect(mix.map((m) => m.video.id)).not.toContain('v0');
  });
});
