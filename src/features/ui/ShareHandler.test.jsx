import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

// What the YouTube app sends with "Share → Calmplay": the link, and the video's title.
vi.mock('@/features/ui/shareTarget', () => ({ SHARED_TEXT: 'https://youtu.be/jNQXAC9IVRw?si=abc Me at the zoo' }));
const addLinks = vi.fn(async () => ({ ok: true, played: true }));
vi.mock('@/features/link-input/useAddLinks', () => ({ useAddLinks: () => addLinks }));
vi.mock('@/features/player/PlayerProvider', () => ({ usePlayer: () => ({ current: { id: 'jNQXAC9IVRw' } }) }));
// "Ask before reloading" (Settings → App) and "running as the installed app", per test.
const flags = { confirmBeforeReload: false, pullToRefresh: false, standalone: false };
vi.mock('@/features/settings/settingsRepo', () => ({ useSettings: () => ({ settings: {} }), useSetting: (k) => [flags[k], () => {}] }));
vi.mock('@/features/pwa/installPrompt', () => ({ isStandalone: () => flags.standalone }));
const notifyInfo = vi.fn();
vi.mock('@/lib/notify', () => ({ notify: { info: (...a) => notifyInfo(...a), warning: vi.fn(), success: vi.fn() } }));

const { ShareHandler, LeaveGuard, PullToRefresh } = await import('@/features/ui/AppEffects');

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

  it('reload confirm: off by default; only in the installed app when switched on; never while hidden', async () => {
    const leave = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    const again = async () => { await act(async () => { root.unmount(); }); host.remove(); await mount(<LeaveGuard />); };
    await mount(<LeaveGuard />);
    expect(leave()).toBe(false);              // default: never asks
    flags.confirmBeforeReload = true;
    await again();
    expect(leave()).toBe(false);              // switched on, but a browser tab: never asks
    flags.standalone = true;
    await again();
    expect(leave()).toBe(true);               // the installed app, switched on: asks
    const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    expect(leave()).toBe(false);              // hidden (a video shared from another app): never
    vis.mockRestore();
    Object.assign(flags, { confirmBeforeReload: false, standalone: false });
  });

  it('pull to refresh: off by default in the installed app, on when switched on; a browser tab is left alone', async () => {
    const ptr = () => document.documentElement.dataset.ptr;
    const again = async () => { await act(async () => { root.unmount(); }); host.remove(); await mount(<PullToRefresh />); };
    await mount(<PullToRefresh />);
    expect(ptr()).toBe(undefined);            // a browser tab: the browser decides
    flags.standalone = true;
    await again();
    expect(ptr()).toBe('off');                // the installed app: pulling down never reloads
    flags.pullToRefresh = true;
    await again();
    expect(ptr()).toBe(undefined);            // switched on in Settings
    Object.assign(flags, { pullToRefresh: false, standalone: false });
  });
});
