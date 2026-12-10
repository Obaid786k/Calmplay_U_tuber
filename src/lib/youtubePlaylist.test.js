import { describe, it, expect, vi } from 'vitest';
import { fetchPlaylistVideoIds } from '@/lib/youtubePlaylist';

// A stand-in YouTube player: `list` decides what getPlaylist() returns once the playlist is cued.
const fake = vi.hoisted(() => {
  const state = { lists: {}, made: 0, destroyed: 0, errorFor: null };
  class Player {
    constructor(mount, opts) {
      state.made += 1;
      this.opts = opts;
      this.cued = false;
      this.list = opts.playerVars.list;
      setTimeout(() => opts.events.onReady(), 0);
    }
    getPlaylist() { return this.cued ? state.lists[this.list] ?? null : null; }
    cuePlaylist() {
      if (state.errorFor === this.list) { setTimeout(() => this.opts.events.onError({ data: 150 }), 0); return; }
      this.cued = true;
      setTimeout(() => this.opts.events.onStateChange({ data: 5 }), 0);
    }
    destroy() { state.destroyed += 1; }
  }
  return { state, Player };
});
vi.mock('@/lib/youtubeIframeApi', () => ({ loadYouTubeIframeApi: () => Promise.resolve({ Player: fake.Player }) }));

describe('fetchPlaylistVideoIds', () => {
  it('reads the ids from a hidden player, then removes it', async () => {
    fake.state.lists.PLok = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'not-an-id'];
    const ids = await fetchPlaylistVideoIds('PLok');
    expect(ids).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb']);
    expect(fake.state.destroyed).toBe(fake.state.made);
    expect(document.querySelector('[data-playlist-reader]')).toBe(null);
  });

  it('rejects for a playlist YouTube refuses, and when it never answers', async () => {
    fake.state.errorFor = 'PLprivate';
    await expect(fetchPlaylistVideoIds('PLprivate')).rejects.toThrow('PLAYLIST_ERROR_150');
    await expect(fetchPlaylistVideoIds('PLempty', { timeoutMs: 50 })).rejects.toThrow('PLAYLIST_TIMEOUT');
    expect(document.querySelector('[data-playlist-reader]')).toBe(null);
  });
});
