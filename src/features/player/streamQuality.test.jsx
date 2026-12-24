import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { heightOf, wentUp, qualityStore, useStreamQuality, SETTLE_MS } from '@/features/player/streamQuality';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('streaming quality', () => {
  let root; let q; let level; const onWentUp = vi.fn(); const onLowered = vi.fn();
  const ytRef = { current: { getPlaybackQuality: () => level } };
  function Probe() { q = useStreamQuality({ ytRef, onWentUp, onLowered }); return null; }
  /** A video loads, plays, and its quality settles. */
  const video = async (to) => { level = to; await act(async () => { q.reset(); q.started(); vi.advanceTimersByTime(SETTLE_MS + 10); }); };

  beforeEach(async () => {
    vi.useFakeTimers(); localStorage.clear(); onWentUp.mockClear(); onLowered.mockClear();
    root = createRoot(document.createElement('div'));
    await act(async () => { root.render(<Probe />); });
  });
  afterEach(async () => { await act(async () => { root.unmount(); }); vi.useRealTimers(); localStorage.clear(); });

  it("reads YouTube's names, and only a real jump out of the low ones counts", () => {
    expect([heightOf('tiny'), heightOf('hd720'), heightOf('unknown'), heightOf(undefined)]).toEqual([144, 720, null, null]);
    expect(wentUp(144, 720)).toBe(true);
    expect(wentUp(360, 480)).toBe(true);
    expect(wentUp(144, 240)).toBe(false);
    expect(wentUp(480, 1080)).toBe(false); // never on a low one
    expect(wentUp(null, 720)).toBe(false);
  });

  it('144p chosen, the choice lost on the next visit → says so once', async () => {
    await video('large');
    expect(onWentUp).not.toHaveBeenCalled();
    await act(async () => { q.changed('tiny'); }); // picked in the ⚙ menu
    expect(q.height).toBe(144);
    expect(qualityStore.get()).toBe(144);
    await video('tiny'); // the next video keeps it
    expect(onWentUp).not.toHaveBeenCalled();
    await video('hd720'); // the app opened again, back on Auto
    expect(onWentUp).toHaveBeenCalledExactlyOnceWith(144, 720);
    onLowered.mockClear();
    await act(async () => { q.changed('hd1080'); });
    expect(onLowered).not.toHaveBeenCalled(); // higher still: the note stays
    await act(async () => { q.changed('hd720'); });
    await video('hd720'); // left like that: no nagging
    expect(onWentUp).toHaveBeenCalledTimes(1);
  });

  it('Auto climbing in the first seconds, or a higher quality you pick yourself, is no surprise', async () => {
    qualityStore.set(720);
    await act(async () => { q.reset(); q.started(); q.changed('small'); });
    expect(qualityStore.get()).toBe(720); // still climbing: not remembered
    level = 'hd720';
    await act(async () => { vi.advanceTimersByTime(SETTLE_MS + 10); });
    await act(async () => { q.changed('tiny'); });
    expect(onLowered).toHaveBeenCalledTimes(1);
    await act(async () => { q.changed('hd1080'); });
    expect(q.height).toBe(1080);
    expect(onWentUp).not.toHaveBeenCalled();
  });
});
