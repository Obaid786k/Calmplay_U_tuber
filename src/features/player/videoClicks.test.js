import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { VIDEO_MENU_HOLD_MS } from '@/config/app';

// Which clicks inside YouTube's frame may have opened its ⚙ menu (then our helpers stay out of the way).
describe('clicks inside the video', () => {
  let now = 0;
  let clicks;
  let report;
  beforeEach(async () => {
    vi.resetModules(); // each test starts with no earlier click
    now = 100_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const m = await import('@/features/player/videoClicks');
    clicks = [];
    m.onVideoClick((c) => clicks.push(c.menu));
    report = m.reportVideoClick;
  });
  afterEach(() => vi.restoreAllMocks());

  it('a mouse click may always be on ⚙', () => {
    report(false);
    expect(clicks).toEqual([true]);
  });

  it('a first tap only shows the controls; one soon after it may be on ⚙', () => {
    report(true);
    now += 2000;
    report(true);
    now += 60_000;
    report(true);
    expect(clicks).toEqual([false, true, false]);
  });

  it('while the menu may be open every tap counts, and starts the wait again', () => {
    report(true);
    now += 1000;
    report(true);
    now += VIDEO_MENU_HOLD_MS - 1000;
    report(true); // still reading the menu
    now += VIDEO_MENU_HOLD_MS - 1000;
    report(true);
    now += VIDEO_MENU_HOLD_MS + 1000;
    report(true); // long gone
    expect(clicks).toEqual([false, true, true, true, false]);
  });

  it('stops telling who has left', async () => {
    const { onVideoClick } = await import('@/features/player/videoClicks');
    const fn = vi.fn();
    onVideoClick(fn)();
    report(false);
    expect(fn).not.toHaveBeenCalled();
  });
});
