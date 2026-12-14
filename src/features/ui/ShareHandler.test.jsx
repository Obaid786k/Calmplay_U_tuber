import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

// What the YouTube app sends with "Share → Calmplay": the link, and the video's title.
vi.mock('@/features/ui/shareTarget', () => ({ SHARED_TEXT: 'https://youtu.be/jNQXAC9IVRw?si=abc Me at the zoo' }));
const addLinks = vi.fn(async () => ({ ok: true, played: true }));
vi.mock('@/features/link-input/useAddLinks', () => ({ useAddLinks: () => addLinks }));
vi.mock('@/features/player/PlayerProvider', () => ({ usePlayer: () => ({ current: { id: 'jNQXAC9IVRw' } }) }));
const notifyInfo = vi.fn();
vi.mock('@/lib/notify', () => ({ notify: { info: (...a) => notifyInfo(...a), warning: vi.fn(), success: vi.fn() } }));

const { ShareHandler, LeaveGuard } = await import('@/features/ui/AppEffects');

let root;
let host;
const mount = async (el) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(el); });
};
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  host?.remove();
  delete window.launchQueue;
  addLinks.mockClear();
  notifyInfo.mockClear();
});

describe('Share → Calmplay (phones)', () => {
  it('plays the shared video at once — only its link counts, not the words of its title', async () => {
    await mount(<ShareHandler />);
    expect(addLinks).toHaveBeenCalledWith('https://youtu.be/jNQXAC9IVRw?si=abc', 'play');
    expect(notifyInfo).not.toHaveBeenCalled();
  });

  it('the app already open: the link arrives through launchQueue (no reload) and plays too', async () => {
    let consumer = null;
    window.launchQueue = { setConsumer: (fn) => { consumer = fn; } };
    await mount(<ShareHandler />);
    addLinks.mockClear();
    await act(async () => { consumer({ targetURL: 'https://calmplay.example/?text=https%3A%2F%2Fyoutube.com%2Fshorts%2FM7lc1UVf-VE&title=A+short' }); });
    expect(addLinks).toHaveBeenCalledWith('https://youtube.com/shorts/M7lc1UVf-VE', 'play');
    await act(async () => { consumer({ targetURL: 'https://calmplay.example/?text=Just+some+words' }); });
    expect(notifyInfo).toHaveBeenCalledWith("That share didn't include a video link", { id: 'share' });
  });

  it('reload confirm: asks while you look at the app, never while it is hidden (sharing from another app)', async () => {
    await mount(<LeaveGuard />);
    const leave = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    expect(leave()).toBe(true);
    const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    expect(leave()).toBe(false);
    vis.mockRestore();
  });
});
