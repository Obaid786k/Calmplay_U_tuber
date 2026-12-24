import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/lib/queryClient';
import { db } from '@/lib/db';
import { UiProvider, useUi } from '@/features/ui/UiProvider';
import { PlayerProvider, usePlayer } from '@/features/player/PlayerProvider';
import { settingsRepo } from '@/features/settings/settingsRepo';
import { MINI_PLAYER } from '@/config/app';
import App from '@/App';

// A stand-in for the YouTube IFrame API that records every call the app makes to the player.
const yt = vi.hoisted(() => {
  const calls = { players: 0, load: 0, cue: 0, play: 0, pause: 0, stop: 0, destroy: 0 };
  const state = { iframe: null, player: null, loaded: [], loadArgs: [], ytState: 1, seeks: [], rate: 1, volume: 50, muted: false, modules: [], captionTrack: null };
  class FakePlayer {
    constructor(mount, opts) {
      calls.players += 1;
      this.opts = opts;
      state.player = this;
      // Like the real API: the mount node is replaced by an iframe.
      state.iframe = document.createElement('iframe');
      mount.replaceWith(state.iframe);
      if (!state.offline) setTimeout(() => opts.events.onReady({ target: this }), 0); // no connection: never ready
    }
    loadVideoById({ videoId, startSeconds }) {
      calls.load += 1;
      state.loaded.push(videoId);
      state.loadArgs.push({ videoId, startSeconds });
      state.rate = 1; // like YouTube: every new video starts at normal speed
      setTimeout(() => this.opts.events.onStateChange({ data: 1 }), 0);
    }
    getPlayerState() { return state.ytState; }
    getPlaybackQuality() { return state.quality; }
    cueVideoById() { calls.cue += 1; }
    playVideo() { calls.play += 1; }
    pauseVideo() { calls.pause += 1; }
    stopVideo() { calls.stop += 1; }
    seekTo(t) { state.seeks.push(t); }
    getVolume() { return state.volume; }
    setVolume(v) { state.volume = v; }
    isMuted() { return state.muted; }
    mute() { state.muted = true; }
    unMute() { state.muted = false; }
    getAvailablePlaybackRates() { return state.rates ?? [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]; }
    getPlaybackRate() { return state.rate; }
    setPlaybackRate(r) { state.rate = r; }
    destroy() { calls.destroy += 1; }
    getCurrentTime() { return 42; }
    loadModule(m) { state.modules.push(`load ${m}`); }
    unloadModule(m) { state.modules.push(`unload ${m}`); }
    getOption(m, k) { return k === 'tracklist' ? [{ languageCode: 'hi' }, { languageCode: 'en' }] : null; }
    setOption(m, k, v) { if (k === 'track') state.captionTrack = v; }
    getDuration() { return 213; }
  }
  return { calls, state, FakePlayer };
});

vi.mock('@/lib/youtubeIframeApi', () => ({ loadYouTubeIframeApi: () => Promise.resolve({ Player: yt.FakePlayer }) }));
vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: () => {} }),
}));

const VIDEO = {
  id: 'M7lc1UVf-VE', title: 'Calm test video', channelTitle: 'Test channel',
  thumbnailUrl: '', durationSec: 213, liveStatus: 'none', embeddable: true,
};

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let ctx = {};
function Probe() {
  ctx = { player: usePlayer(), ui: useUi() };
  return null;
}

async function flush(ms = 20) {
  await act(async () => { await new Promise((r) => setTimeout(r, ms)); });
}
async function until(check, label) {
  for (let i = 0; i < 150; i += 1) {
    if (await check()) return;
    await flush();
  }
  throw new Error(`Timed out waiting for ${label}`);
}
const press = (key) => act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); });
const pointer = (el, type, x, y) => act(async () => {
  el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
});
async function resizeTo(w, h) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: h });
  await act(async () => { window.dispatchEvent(new Event('resize')); });
}
/** No element from the dock up to <body> may be hidden — that would break position: fixed / stop video. */
function hiddenAncestor(el) {
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    if (n.classList.contains('hidden')) return n;
  }
  return null;
}

beforeAll(() => {
  window.matchMedia = (query) => ({
    matches: false, media: query, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  });
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true, status: 200, statusText: 'OK',
    headers: { get: () => null },
    json: async () => ({ items: [], notFound: [] }),
  })));
});

// Each test starts like a fresh visit: no "continue where you left off" from an earlier test.
beforeEach(() => { localStorage.removeItem('calmplay-resume'); });

afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('pages, the floating mini player and the video', () => {
  it('keeps one player playing through History, Settings, dragging, resizing and theme changes', async () => {
    await db.open();
    await db.history.clear();
    await db.settings.clear();
    await resizeTo(1024, 768);
    // A position saved last time must be reused.
    localStorage.setItem(MINI_PLAYER.storageKey, JSON.stringify({ x: 100, y: 120 }));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider>
            <PlayerProvider>
              <App />
              <Probe />
            </PlayerProvider>
          </UiProvider>
        </QueryClientProvider>,
      );
    });
    await flush();

    // Right panel: Queue | Recent only — no History tab, no Settings.
    const tabs = [...host.querySelectorAll('[role="tab"]')].map((t) => t.textContent);
    expect(tabs.some((t) => t.startsWith('Queue'))).toBe(true);
    expect(tabs).toContain('Recent');
    expect(tabs).not.toContain('History');
    expect(host.querySelector('aside').textContent).not.toContain('Appearance');

    // ---- play a video in the big player ----
    await act(async () => { ctx.player.playNow(VIDEO); });
    await until(() => ctx.player.status === 'playing', 'playback to start');
    const dock = host.querySelector('[data-player-slot]');
    const iframe = yt.state.iframe;
    expect(dock.dataset.mode).toBe('big');
    expect(dock.contains(iframe)).toBe(true);
    const before = { ...yt.calls };
    expect(before).toMatchObject({ players: 1, load: 1, pause: 0, stop: 0, destroy: 0 });
    const untouched = () => {
      expect(host.querySelector('[data-player-slot]')).toBe(dock); // same element, never remounted
      expect(dock.contains(iframe)).toBe(true);                     // iframe never moved
      expect(iframe.isConnected).toBe(true);
      expect(hiddenAncestor(dock)).toBe(null);                      // nothing above it is display:none
      expect(ctx.player.status).toBe('playing');
    };

    // ---- suggestions: switched off for now (FEATURES.suggestions) — no section, no /trending call ----
    expect(host.querySelector('section[aria-label="Suggestions"]')).toBe(null);
    expect(fetch.mock.calls.some(([url]) => String(url).includes('/trending'))).toBe(false);
    untouched();
    expect(yt.calls).toEqual(before);

    // ---- reload / close while a video is on: no "Reload?" box (it's an installed-app option, off) ----
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(false);

    // ---- 1. open the Library (H, History tab): mini player at the saved position, still playing ----
    await press('h');
    await until(() => host.querySelector('#library-title'), 'the Library page');
    expect(host.querySelector('#library-tab-history').getAttribute('aria-selected')).toBe('true');
    expect(dock.dataset.mode).toBe('mini');
    expect(dock.style.left).toBe('100px');
    expect(dock.style.top).toBe('120px');
    expect(dock.style.width).toBe('360px');
    const bar = dock.querySelector('[data-mini-bar]');
    expect(bar.textContent).toContain(VIDEO.title);
    expect(bar.compareDocumentPosition(iframe) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // bar sits above the video
    untouched();
    expect(yt.calls).toEqual(before);
    const navButton = (label) => [...host.querySelector('nav[aria-label="Main"]').querySelectorAll('button')].find((b) => b.textContent === label);
    expect(navButton('Library').getAttribute('aria-current')).toBe('true');

    // ---- drag: pointer events, iframe ignores the pointer meanwhile, clamped, saved ----
    await pointer(bar, 'pointerdown', 110, 130);
    expect(iframe.style.pointerEvents).toBe('none');
    await pointer(bar, 'pointermove', 5000, -500);           // far outside the window
    const maxX = 1024 - 360 - MINI_PLAYER.edgeGap;
    expect(dock.style.left).toBe(`${maxX}px`);
    expect(dock.style.top).toBe(`${MINI_PLAYER.edgeGap}px`);
    await pointer(bar, 'pointerup', 5000, -500);
    expect(iframe.style.pointerEvents).toBe('');
    expect(JSON.parse(localStorage.getItem(MINI_PLAYER.storageKey))).toEqual({ x: maxX, y: MINI_PLAYER.edgeGap });
    untouched();
    expect(yt.calls).toEqual(before);

    // ---- resize to a phone: docked above the bottom bar, full width less the gaps (like YouTube's) ----
    await resizeTo(420, 300);
    expect(dock.hasAttribute('data-dock')).toBe(true);
    expect(dock.style.width).toBe(`${420 - 2 * MINI_PLAYER.dockGap}px`);
    expect(dock.style.height).toBe(`${MINI_PLAYER.dockHeight}px`);
    expect(dock.style.left).toBe(`${MINI_PLAYER.dockGap}px`);
    expect(dock.querySelector('[data-mini-dock]').textContent).toContain(VIDEO.title);
    expect(dock.querySelector('[data-mini-bar]')).toBe(null);
    expect(dock.querySelector('iframe')).toBe(iframe); // the same video, never reloaded
    await resizeTo(1024, 768);
    expect(dock.hasAttribute('data-dock')).toBe(false);
    expect(dock.style.left).toBe(`${maxX}px`);

    // ---- 2. Library → Settings (,): mini player stays where it is, still playing ----
    await press(',');
    await until(() => host.querySelector('#settings-title'), 'the Settings page');
    expect(ctx.ui.mainView).toBe('settings');
    expect(dock.dataset.mode).toBe('mini');
    expect(dock.style.left).toBe(`${maxX}px`);
    expect(navButton('Settings').getAttribute('aria-current')).toBe('true');
    expect(host.textContent).toContain('Appearance');
    untouched();
    expect(yt.calls).toEqual(before);

    // ---- 4. Esc: back to the big player, still playing ----
    await press('Escape');
    await flush();
    expect(ctx.ui.mainView).toBe('player');
    expect(dock.dataset.mode).toBe('big');
    expect(dock.style.left).toBe('');
    expect(navButton('Home').getAttribute('aria-current')).toBe('true');
    untouched();
    expect(yt.calls).toEqual(before);

    // ---- 5. themes don't touch the player ----
    for (const theme of ['aurora', 'paper', 'light', 'dark']) {
      await act(async () => { await settingsRepo.set('theme', theme); });
      await until(() => document.documentElement.dataset.theme === theme, `the ${theme} theme`);
      untouched();
    }
    expect(yt.calls).toEqual(before);

    // Recent tab lists the video as "Playing now".
    await act(async () => { ctx.ui.setView('recent'); });
    await until(() => host.textContent.includes('Playing now'), 'the Recent tab row');
    expect(host.textContent).toContain('See full history');

    // ---- Close (×) on the mini player: pauses and hides it until back to the player ----
    await act(async () => { ctx.ui.openHistory(); });
    await until(() => host.querySelector('#library-title'), 'the Library page again');
    expect(dock.dataset.mode).toBe('mini');
    await act(async () => { dock.querySelector('[aria-label="Close mini player"]').click(); });
    expect(yt.calls.pause).toBe(before.pause + 1);
    expect(dock.dataset.mode).toBe('parked');
    expect(dock.getAttribute('aria-hidden')).toBe('true');
    expect(dock.contains(iframe)).toBe(true);
    expect(hiddenAncestor(dock)).toBe(null);
    await press('Escape');
    await flush();
    expect(dock.dataset.mode).toBe('big');
    expect(yt.calls).toMatchObject({ players: 1, load: 1, cue: 0, stop: 0, destroy: 0 });

    await act(async () => { root.unmount(); });
    host.remove();
  });
});

// ---------------------------------------------------------------------------------------------
// Loop queue: played videos stay in the queue. The playing one is always the top row ("Playing");
// the one that just played goes to the bottom, so the list turns round like the loop does.
// History / Recent: one row per video, the last played on top.
// ---------------------------------------------------------------------------------------------
describe('loop queue and history', () => {
  it('keeps the queue intact while looping, and never duplicates history', async () => {
    const { queueRepo } = await import('@/features/queue/queueRepo');
    const { historyRepo } = await import('@/features/history/historyRepo');
    const vid = (id, title) => ({ ...VIDEO, id: id.padEnd(11, 'q'), title });
    const [A, B, C] = [vid('loopa', 'Loop A'), vid('loopb', 'Loop B'), vid('loopc', 'Loop C')];
    const ids = [A.id, B.id, C.id];
    const ended = () => act(async () => { yt.state.player.opts.events.onStateChange({ data: 0 }); });
    const lastLoaded = () => yt.state.loaded[yt.state.loaded.length - 1];
    const queueIds = async () => (await queueRepo.all()).map((r) => r.videoId);

    await db.open();
    await Promise.all([db.queue.clear(), db.history.clear(), db.settings.clear()]);
    await queueRepo.addMany([A, B, C]);
    await settingsRepo.set('loopQueue', true);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    await until(() => host.querySelectorAll('aside li').length === 3, 'the queue to show 3 rows');

    // Play the first queue row: it stays in the queue, marked "Playing"; B is "Next".
    const firstRow = (await queueRepo.all())[0];
    await act(async () => { await ctx.player.playFromQueue(firstRow.id); });
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === A.id, 'A to play');
    expect(await queueIds()).toEqual(ids);
    await until(() => host.querySelector('aside li')?.textContent.includes('Playing'), 'the Playing badge');
    const rowsText = [...host.querySelectorAll('aside li')].map((li) => li.textContent);
    expect(rowsText[0]).toContain('Playing');
    expect(rowsText[1]).toContain('Next');

    // A ends → B, B ends → C, C ends → wraps to A. Nothing leaves the queue; the playing one is on top.
    for (const [expected, order] of [[B.id, [B.id, C.id, A.id]], [C.id, [C.id, A.id, B.id]], [A.id, ids]]) {
      await ended();
      await until(() => lastLoaded() === expected, `${expected} to load`);
      await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === expected, `${expected} to play`);
      await until(async () => (await queueIds()).join() === order.join(), `${expected} on top, the rest in loop order`);
    }

    // History / Recent: A played twice, still one row each, and A (played last) is on top.
    await until(async () => (await historyRepo.all())[0]?.videoId === A.id, 'A on top of history');
    const hist = await historyRepo.all();
    expect(hist.map((h) => h.videoId)).toEqual([A.id, C.id, B.id]);
    expect(new Set(hist.map((h) => h.videoId)).size).toBe(hist.length);
    expect(hist[0].playCount).toBe(2);

    // Loop OFF: A has now been played → it leaves the queue; B plays and stays on as "Playing".
    await act(async () => { await settingsRepo.set('loopQueue', false); });
    await flush();
    await ended();
    await until(() => lastLoaded() === B.id, 'B after turning loop off');
    expect(await queueIds()).toEqual([B.id, C.id]);

    await act(async () => { root.unmount(); });
    host.remove();
  });
});

// ---------------------------------------------------------------------------------------------
// Regression: playing a video FROM THE QUEUE (loop off) must continue with the row after it —
// it used to jump back to the top of the queue.
// ---------------------------------------------------------------------------------------------
describe('playing from the queue (loop off)', () => {
  it('continues with the row after the one you clicked, and explains when autoplay is off', async () => {
    const { queueRepo } = await import('@/features/queue/queueRepo');
    const vid = (id, title) => ({ ...VIDEO, id: id.padEnd(11, 'z'), title });
    const [A, B, C] = [vid('quea', 'Queue A'), vid('queb', 'Queue B'), vid('quec', 'Queue C')];
    const ended = () => act(async () => { yt.state.player.opts.events.onStateChange({ data: 0 }); });
    const lastLoaded = () => yt.state.loaded[yt.state.loaded.length - 1];
    const queueIds = async () => (await queueRepo.all()).map((r) => r.videoId);

    await db.open();
    await Promise.all([db.queue.clear(), db.history.clear(), db.settings.clear()]);
    await queueRepo.addMany([A, B, C]);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    await until(() => host.querySelectorAll('aside li').length === 3, 'the queue to show 3 rows');

    // Click the MIDDLE row (B).
    const rowB = (await queueRepo.all())[1];
    await act(async () => { await ctx.player.playFromQueue(rowB.id); });
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === B.id, 'B to play');
    // B comes to the top, marked Playing; A (above it) goes to the end — the play order stays B, C, A
    await until(async () => (await queueIds()).join() === [B.id, C.id, A.id].join(), 'B on top, then C, then A');
    // the queue already says what comes next: C, not A
    await until(() => [...host.querySelectorAll('aside li')].some((li) => li.textContent.includes('Next') && li.textContent.includes('Queue C')), 'C marked Next');
    expect([...host.querySelectorAll('aside li')].find((li) => li.textContent.includes('Queue B')).textContent).toContain('Playing');

    await ended();
    await until(() => lastLoaded() === C.id, 'C (the row after B) to play next');
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === C.id, 'C to play');
    expect(await queueIds()).toEqual([C.id, A.id]); // B has played → gone; C on top

    // Reached the bottom: the row above (A) still plays afterwards — nothing is lost.
    await ended();
    await until(() => lastLoaded() === A.id, 'A after reaching the bottom');
    await until(() => ctx.player.status === 'playing', 'A to play');
    expect(await queueIds()).toEqual([A.id]);

    // A player hiccup (YouTube error 5): one quiet retry of the same video from where it was (not
    // counted as another play). If it fails again, a video that was already playing is NOT skipped
    // half-way (phones: a dropped connection, a locked screen) — it waits with Try again.
    const { historyRepo } = await import('@/features/history/historyRepo');
    await act(async () => { await queueRepo.addMany([B]); });
    const playsBefore = (await historyRepo.all()).find((h) => h.videoId === A.id)?.playCount;
    const loadsBefore = yt.state.loadArgs.length;
    await act(async () => { yt.state.player.opts.events.onError({ data: 5 }); });
    await until(() => yt.state.loadArgs.length === loadsBefore + 1, 'the quiet retry');
    expect(yt.state.loadArgs.at(-1)).toEqual({ videoId: A.id, startSeconds: 42 }); // same video, same spot
    expect(ctx.player.error).toBe(null); // no error card for a hiccup we recovered from
    await until(() => ctx.player.status === 'playing', 'A playing again');
    expect((await historyRepo.all()).find((h) => h.videoId === A.id)?.playCount).toBe(playsBefore);
    await act(async () => { yt.state.player.opts.events.onError({ data: 5 }); });
    await until(() => ctx.player.error?.code === 5, 'an error card: A had been playing');
    expect(ctx.player.current?.id).toBe(A.id); // not skipped half-way
    expect(lastLoaded()).toBe(A.id);
    const loadsAfterFail = yt.state.loadArgs.length;
    await act(async () => { ctx.player.retry(); });
    await until(() => yt.state.loadArgs.length === loadsAfterFail + 1, 'Try again');
    expect(yt.state.loadArgs.at(-1)).toEqual({ videoId: A.id, startSeconds: 42 }); // from where it was
    await until(() => ctx.player.status === 'playing', 'A playing again after Try again');
    await ended();
    await until(() => lastLoaded() === B.id, 'B after A ended');
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === B.id, 'B to play');

    // The same hiccup in the last seconds (YouTube can't load the final piece after a seek to the
    // end) counts as the end: straight on to the next video, no retry of the last 2 seconds.
    await act(async () => { await queueRepo.addMany([C]); });
    const realTime = yt.FakePlayer.prototype.getCurrentTime;
    yt.FakePlayer.prototype.getCurrentTime = () => 211; // of 213
    const loadsNearEnd = yt.state.loadArgs.length;
    await act(async () => { yt.state.player.opts.events.onError({ data: 5 }); });
    yt.FakePlayer.prototype.getCurrentTime = realTime;
    await until(() => lastLoaded() === C.id, 'C after B failed at its end');
    expect(yt.state.loadArgs.length).toBe(loadsNearEnd + 1); // no retry of B
    expect(ctx.player.error).toBe(null);
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === C.id, 'C to play');

    // Autoplay off: nothing follows, and the player says why.
    await act(async () => { await settingsRepo.set('autoplayNext', false); });
    await flush();
    await ended();
    await until(() => (ctx.player.note?.text ?? '').includes('Autoplay next is off'), 'the autoplay-off hint');

    await act(async () => { root.unmount(); });
    host.remove();
  });
});

// ---------------------------------------------------------------------------------------------
// Playing something directly (Recent, History, search, a link): it shows on TOP of the queue
// as "Playing", the queue carries on after it, and nothing is ever doubled.
// ---------------------------------------------------------------------------------------------
describe('playing directly from Recent / History / search', () => {
  it('puts the video on top of the queue as Playing and carries on from there', async () => {
    const { queueRepo } = await import('@/features/queue/queueRepo');
    const vid = (id, title) => ({ ...VIDEO, id: id.padEnd(11, 'y'), title });
    const [A, B, X, Y] = [vid('dira', 'Direct A'), vid('dirb', 'Direct B'), vid('dirx', 'Direct X'), vid('diry', 'Direct Y')];
    const ended = () => act(async () => { yt.state.player.opts.events.onStateChange({ data: 0 }); });
    const lastLoaded = () => yt.state.loaded[yt.state.loaded.length - 1];
    const queueIds = async () => (await queueRepo.all()).map((r) => r.videoId);
    const rowText = (title) => [...host.querySelectorAll('aside li')].find((li) => li.textContent.includes(title))?.textContent ?? '';

    await db.open();
    await Promise.all([db.queue.clear(), db.history.clear(), db.settings.clear()]);
    await queueRepo.addMany([A, B]);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    await until(() => host.querySelectorAll('aside li').length === 2, 'the queue to show 2 rows');

    // Play X straight from Recent (it isn't queued): it appears on top, marked Playing; A is Next.
    await act(async () => { await ctx.player.playNow(X); });
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === X.id, 'X to play');
    expect(await queueIds()).toEqual([X.id, A.id, B.id]);
    await until(() => rowText('Direct X').includes('Playing'), 'X marked Playing on top');
    expect(host.querySelector('aside li').textContent).toContain('Direct X');
    expect(rowText('Direct A')).toContain('Next');

    // X ends → it has played (loop off) and leaves; A plays from the top.
    await ended();
    await until(() => lastLoaded() === A.id, 'A after X');
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === A.id, 'A to play');
    expect(await queueIds()).toEqual([A.id, B.id]);

    // Playing something that's already queued moves it to the top instead of adding it twice.
    await act(async () => { await ctx.player.playNow(B); });
    await until(() => ctx.player.current?.id === B.id && ctx.player.status === 'playing', 'B to play');
    expect(await queueIds()).toEqual([B.id]); // A had played; B moved up, no duplicate

    // Loop on: the current one stays in the loop, the new one goes on top.
    await act(async () => { await settingsRepo.set('loopQueue', true); });
    await flush();
    await act(async () => { await ctx.player.playNow(Y); });
    await until(() => ctx.player.current?.id === Y.id && ctx.player.status === 'playing', 'Y to play');
    expect(await queueIds()).toEqual([Y.id, B.id]);

    await act(async () => { root.unmount(); });
    host.remove();
  });
});

describe('Home: the landing page, and the player opens when you play', () => {
  it('opens on Home (no empty player), plays into the player, and says so calmly when there is no mix', async () => {
    const { historyRepo } = await import('@/features/history/historyRepo');
    await db.open();
    await Promise.all([db.queue.clear(), db.history.clear(), db.settings.clear()]);
    await resizeTo(1024, 768);
    const H = { ...VIDEO, id: 'homevideo1h', title: 'Home history video' };
    await historyRepo.upsert(H);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    const slot = () => host.querySelector('[data-player-slot]');
    const navButton = (label) => [...host.querySelector('nav[aria-label="Main"]').querySelectorAll('button')].find((b) => b.textContent === label);

    // Landing: Home with your history — no player box until something plays.
    await until(() => host.querySelector('#home-title'), 'the Home page');
    expect(ctx.ui.mainView).toBe('home');
    expect(slot().dataset.mode).toBe('parked');
    expect(navButton('Home').getAttribute('aria-current')).toBe('true');
    await until(() => host.querySelector('section[aria-label="Jump back in"]')?.textContent.includes(H.title), 'history cards');
    // One video is not enough for a mix: a calm note instead of an empty shelf.
    await until(() => host.querySelector('section[aria-label="Mix for you"] [data-mix-empty]'), 'the "No suggestions yet" note');
    expect(host.querySelector('[data-mix-empty]').textContent).toContain('No suggestions yet');
    // Nothing loaded: I, Esc and cinema mode (T) never open an empty player.
    await press('i');
    await press('Escape');
    await press('t');
    await flush();
    expect(ctx.ui.mainView).toBe('home');
    expect(ctx.ui.focusMode).toBe(false);

    // Play from a card → the player opens, big.
    await act(async () => { host.querySelector('section[aria-label="Jump back in"] button[title="Home history video"]').click(); });
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === H.id, 'the history video to play');
    expect(ctx.ui.mainView).toBe('player');
    expect(slot().dataset.mode).toBe('big');
    // Under the player: the same calm note, in one line.
    await until(() => host.querySelector('[data-mix-empty].mix-empty-compact'), 'the short note under the player');

    // Home (rail) → the feed again; the video carries on in the mini player.
    await act(async () => { navButton('Home').click(); });
    await until(() => ctx.ui.mainView === 'home' && slot().dataset.mode === 'mini', 'Home with the mini player');
    expect(ctx.player.status).toBe('playing');
    expect(host.querySelector('#home-title')).not.toBe(null);
    // Expanding the mini player opens the player again.
    await act(async () => { ctx.ui.openPlayer(); });
    await until(() => slot().dataset.mode === 'big', 'big again');

    // Everything reset while the player is open: back to Home, never an empty player.
    await act(async () => { ctx.player.reset(); });
    await until(() => ctx.ui.mainView === 'home', 'back to Home');
    expect(slot().dataset.mode).toBe('parked');

    await act(async () => { root.unmount(); });
    host.remove();
  });
});

// ---------------------------------------------------------------------------------------------
// Keyboard: Space (anywhere but text boxes), 0–9 jump, Shift + arrows speed, F full screen, T focus.
// ---------------------------------------------------------------------------------------------
describe('keyboard shortcuts', () => {
  it('controls the video like YouTube', async () => {
    const key = (k, opts = {}, target = window) => act(async () => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k === ' ' ? 'Space' : undefined, bubbles: true, cancelable: true, ...opts }));
      target.dispatchEvent(new KeyboardEvent('keyup', { key: k, code: k === ' ' ? 'Space' : undefined, bubbles: true, cancelable: true, ...opts }));
    });
    // jsdom has no Fullscreen API: a tiny stand-in that tracks the element.
    let fsEl = null;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fsEl });
    HTMLElement.prototype.requestFullscreen = function requestFullscreen() { fsEl = this; return Promise.resolve(); };
    document.exitFullscreen = () => { fsEl = null; return Promise.resolve(); };

    await db.open();
    await Promise.all([db.queue.clear(), db.history.clear(), db.settings.clear()]);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    await flush();
    await act(async () => { await ctx.player.playNow({ ...VIDEO, id: 'keyboardvid' }); });
    await until(() => ctx.player.status === 'playing', 'playback');

    // Space with a BUTTON focused: pauses the video and does NOT click that button.
    const copyBtn = host.querySelector('[aria-label="Copy link"]');
    let clicked = 0;
    copyBtn.addEventListener('click', () => { clicked += 1; });
    copyBtn.focus();
    const pauses = yt.calls.pause;
    await key(' ', {}, copyBtn);
    expect(yt.calls.pause).toBe(pauses + 1);
    expect(clicked).toBe(0);

    // Space while typing in the search box: just types, the video is left alone.
    const search = host.querySelector('#search-input');
    search.focus();
    const plays = yt.calls.play;
    await key(' ', {}, search);
    expect(yt.calls.play).toBe(plays);
    expect(yt.calls.pause).toBe(pauses + 1);
    search.blur();

    // 0–9: jump to that tenth of the video (fake duration 213s).
    await key('5');
    expect(yt.state.seeks.at(-1)).toBeCloseTo(106.5, 1);
    await key('0');
    expect(yt.state.seeks.at(-1)).toBe(0);

    // Shift + arrows: speed steps, kept as chosen.
    await key('ArrowRight', { shiftKey: true });
    expect(yt.state.rate).toBe(1.25);
    await key('ArrowUp', { shiftKey: true });
    expect(yt.state.rate).toBe(1.5);
    await key('ArrowLeft', { shiftKey: true });
    await key('ArrowDown', { shiftKey: true });
    expect(yt.state.rate).toBe(1);

    // ↑ / ↓: volume in 5% steps (no click on the video needed); M: mute / unmute; ← / →: 5 s.
    yt.state.volume = 50;
    yt.state.muted = false;
    await key('ArrowUp');
    expect(yt.state.volume).toBe(55);
    await key('ArrowDown');
    await key('ArrowDown');
    expect(yt.state.volume).toBe(45);
    await key('m');
    expect(yt.state.muted).toBe(true);
    await key('ArrowUp'); // up while muted: sound back on first
    expect(yt.state.muted).toBe(false);
    expect(yt.state.volume).toBe(50);
    await key('ArrowLeft');
    expect(yt.state.seeks.at(-1)).toBe(37); // fake current time 42 − 5

    // F: the video full screen, F again: back.
    await key('f');
    expect(document.fullscreenElement).toBe(host.querySelector('[data-stage]'));
    await key('f');
    expect(document.fullscreenElement).toBe(null);

    // T: focus mode (it used to be F) — cinema style: only logo + video; controls fade when the
    // mouse rests, come back when it moves; a click on the video while they're hidden plays/pauses.
    await key('t');
    expect(ctx.ui.focusMode).toBe(true);
    expect(host.querySelector('section[aria-label="Now playing"]').closest('.hidden')).not.toBe(null);
    expect(host.querySelector('nav[aria-label="Main"]')).toBe(null);
    expect(document.documentElement.dataset.chrome).toBe(undefined);
    // Cinema look: the dark room with the video's glow and the "Now showing" strip instead of the
    // top bar. No control bar of our own: YouTube's player controls (and the keys) do that.
    expect(document.documentElement.dataset.cinema).toBe('');
    expect(host.querySelector('.cinema-backdrop .cinema-ambient')).not.toBe(null);
    expect(host.querySelector('#search-input')).toBe(null);
    // the top row: the app's logo (left) and ✕ (right), no title to see; both fade with the cursor.
    // Screen readers get the page's name (h1) there: the title under the video isn't on this screen.
    expect(host.querySelector('header.cinema-top [aria-label="Calmplay"]')).not.toBe(null);
    expect(host.querySelector('header.cinema-top h1.sr-only').textContent).toContain('Calm test video');
    expect([...host.querySelectorAll('header.cinema-top > :not(h1)')].map((n) => n.textContent).join('')).toBe('Calmplay');
    const exit = host.querySelector('header.cinema-top button[aria-label="Exit cinema mode"]');
    expect(exit.classList.contains('chrome-fade')).toBe(true);
    expect(host.querySelector('[aria-label="Cinema controls"]')).toBe(null);
    await until(() => document.documentElement.dataset.chrome === 'idle', 'the controls to fade (mouse resting)');
    expect(host.querySelector('header .chrome-fade')).not.toBe(null);
    await act(async () => { window.dispatchEvent(new MouseEvent('pointermove', { bubbles: true })); });
    expect(document.documentElement.dataset.chrome).toBe(undefined); // moved → back
    await until(() => document.documentElement.dataset.chrome === 'idle', 'the controls to fade again');
    const pausesBefore = yt.calls.pause + yt.calls.play;
    await act(async () => { host.querySelector('[data-stage] > div').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })); });
    expect(yt.calls.pause + yt.calls.play).toBe(pausesBefore + 1); // the click still reached "the video"
    expect(document.documentElement.dataset.chrome).toBe(undefined);
    await key('Escape');
    expect(ctx.ui.focusMode).toBe(false);
    expect(document.documentElement.dataset.chrome).toBe(undefined);
    expect(document.documentElement.dataset.cinema).toBe(undefined);
    expect(host.querySelector('.cinema-backdrop')).toBe(null);
    expect(host.querySelector('#search-input')).not.toBe(null);

    // Every view, mouse only: a resting mouse is let go of after 0.2 s (YouTube's bar hides), never
    // "idle" outside cinema; a click mid-video plays / pauses, one near its edge (YouTube's
    // buttons) only gives the mouse back.
    await act(async () => { yt.state.player.opts.events.onStateChange({ data: 1 }); });
    await until(() => ctx.player.status === 'playing', 'playing (normal view)');
    const mouseEv = (type, clientY = 0) => {
      const e = new MouseEvent(type, { bubbles: true, clientY });
      Object.defineProperty(e, 'pointerType', { value: 'mouse' });
      return e;
    };
    const stageEl = host.querySelector('main [data-stage]');
    stageEl.getBoundingClientRect = () => ({ top: 0, bottom: 400, left: 0, right: 700, width: 700, height: 400 });
    await act(async () => { window.dispatchEvent(mouseEv('pointermove')); });
    expect(document.documentElement.dataset.chrome).toBe(undefined);
    await until(() => document.documentElement.dataset.chrome === 'armed', 'the mouse let go of (0.2 s)');
    await flush(600);
    expect(document.documentElement.dataset.chrome).toBe('armed'); // no cinema bars to hide: never idle
    const n0 = yt.calls.pause + yt.calls.play;
    await act(async () => { stageEl.firstElementChild.dispatchEvent(mouseEv('pointerdown', 390)); });
    expect(yt.calls.pause + yt.calls.play).toBe(n0); // YouTube's bar zone: no pause by mistake
    expect(document.documentElement.dataset.chrome).toBe(undefined);
    await flush(600);
    expect(document.documentElement.dataset.chrome).toBe(undefined); // still on YouTube's bar: kept
    await act(async () => { stageEl.firstElementChild.dispatchEvent(mouseEv('pointermove', 200)); });
    await until(() => document.documentElement.dataset.chrome === 'armed', 'let go of again (mid-video)');
    await act(async () => { stageEl.firstElementChild.dispatchEvent(mouseEv('pointerdown', 200)); });
    expect(yt.calls.pause + yt.calls.play).toBe(n0 + 1); // mid-video: play / pause
    // a mouse that comes to rest on YouTube's bar (its CC button…) is never let go of: its click must reach YouTube
    await act(async () => { stageEl.firstElementChild.dispatchEvent(mouseEv('pointermove', 390)); });
    await flush(600);
    expect(document.documentElement.dataset.chrome).toBe(undefined);
    await act(async () => { stageEl.firstElementChild.dispatchEvent(mouseEv('pointermove', 200)); });
    await until(() => document.documentElement.dataset.chrome === 'armed', 'let go of again, mid-video');
    delete stageEl.getBoundingClientRect;
    await act(async () => { window.dispatchEvent(new MouseEvent('pointermove', { bubbles: true })); }); // back to "no mouse"

    await act(async () => { root.unmount(); });
    host.remove();
    delete document.fullscreenElement;
    delete HTMLElement.prototype.requestFullscreen;
    delete document.exitFullscreen;
  }, 20_000); // waits for the focus-mode fade twice (~3 s each)
});

// ---------------------------------------------------------------------------------------------
// Regression: shortcuts must not "freeze" after a while, nor stop working on the next video.
// ---------------------------------------------------------------------------------------------
describe('shortcuts keep working', () => {
  it('after focus got stuck in the video, after a drag, after a search, and on the next video', async () => {
    const { queueRepo } = await import('@/features/queue/queueRepo');
    const key = (k, opts = {}, target = window) => act(async () => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k === ' ' ? 'Space' : undefined, bubbles: true, cancelable: true, ...opts }));
      target.dispatchEvent(new KeyboardEvent('keyup', { key: k, code: k === ' ' ? 'Space' : undefined, bubbles: true, cancelable: true, ...opts }));
    });
    const ended = () => act(async () => { yt.state.player.opts.events.onStateChange({ data: 0 }); });
    const lastLoaded = () => yt.state.loaded[yt.state.loaded.length - 1];
    let fsEl = null;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fsEl });
    HTMLElement.prototype.requestFullscreen = function requestFullscreen() { fsEl = this; return Promise.resolve(); };
    document.exitFullscreen = () => { fsEl = null; return Promise.resolve(); };
    delete yt.state.rates;

    const vid = (id, title) => ({ ...VIDEO, id: id.padEnd(11, 'k'), title });
    const [A, B, LIVE] = [vid('keya', 'Key A'), vid('keyb', 'Key B'), { ...vid('keylive', 'Key Live'), liveStatus: 'live' }];
    await db.open();
    await Promise.all([db.queue.clear(), db.history.clear(), db.settings.clear()]);
    await queueRepo.addMany([B]);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    await flush();
    await act(async () => { await ctx.player.playNow(A); });
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === A.id, 'A to play');
    const stage = host.querySelector('[data-stage]');

    // 1) Focus ends up INSIDE the video without the page ever losing focus (no window blur):
    //    it must come back to the player frame by itself, and the keys work again.
    yt.state.iframe.tabIndex = 0;
    yt.state.iframe.focus();
    expect(document.activeElement).toBe(yt.state.iframe);
    await until(() => document.activeElement === stage, 'focus to come back from the video');
    await key('ArrowRight', { shiftKey: true });
    expect(yt.state.rate).toBe(1.25);

    // 2) A queue drag handle that kept focus after a mouse drag doesn't swallow Space any more.
    await until(() => host.querySelector('aside [aria-roledescription="sortable"]'), 'a drag handle');
    const handle = host.querySelector('aside [aria-roledescription="sortable"]');
    handle.focus();
    const pauses = yt.calls.pause;
    await key(' ', {}, handle);
    expect(yt.calls.pause).toBe(pauses + 1);

    // 3) After a search, the box lets go of the keyboard; Esc leaves any box too.
    const search = host.querySelector('#search-input');
    search.focus();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search, 'calm music');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { search.form.requestSubmit(); });
    expect(document.activeElement).not.toBe(search);
    host.querySelector('#link-input').focus();
    await key('Escape', {}, host.querySelector('#link-input'));
    expect(document.activeElement).not.toBe(host.querySelector('#link-input'));

    // 4) The NEXT video: the chosen speed is applied again (YouTube resets it), and F still works.
    await ended();
    await until(() => lastLoaded() === B.id, 'B to load');
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === B.id, 'B to play');
    expect(yt.state.rate).toBe(1.25);
    await key('ArrowRight', { shiftKey: true });
    expect(yt.state.rate).toBe(1.5);
    // Speed / volume show as a small pill INSIDE the player (so full screen shows it too), not a toast.
    const osd = () => stage.querySelector('.player-osd[data-on]');
    await until(() => osd()?.textContent === 'Speed 1.5×', 'the speed pill in the player');
    await key('f');
    expect(document.fullscreenElement).toBe(stage);
    await key('ArrowRight', { shiftKey: true });
    await until(() => osd()?.textContent === 'Speed 1.75×', 'the speed pill in full screen');
    await key('ArrowUp');
    await until(() => /^Volume \d+%$/.test(osd()?.textContent ?? ''), 'the volume pill');
    await until(() => !osd(), 'the pill to go away by itself');
    // Repeat and captions say so in the same pill (not a toast).
    await key('r');
    await until(() => osd()?.textContent === 'Repeat on', 'the repeat pill');
    await key('r');
    await until(() => osd()?.textContent === 'Repeat off', 'repeat off');
    await key('c');
    await until(() => /^Captions on/.test(osd()?.textContent ?? ''), 'the captions pill');
    await key('c');
    await until(() => osd()?.textContent === 'Captions off', 'captions off');
    expect(document.querySelector('.cp-toast')?.textContent ?? '').not.toMatch(/Repeat|Captions/);
    yt.state.captionTrack = null;
    yt.state.modules.length = 0;
    await key('ArrowLeft', { shiftKey: true });
    await key('f');
    expect(document.fullscreenElement).toBe(null);
    // T from full screen: leaves full screen and lands in cinema mode (also when already in it).
    await key('f');
    await key('t');
    expect(document.fullscreenElement).toBe(null);
    await until(() => ctx.ui.focusMode === true, 'cinema mode from full screen');
    await key('f');
    await key('t');
    expect(document.fullscreenElement).toBe(null);
    await flush();
    expect(ctx.ui.focusMode).toBe(true);
    await key('t');
    await until(() => ctx.ui.focusMode === false, 'T again: out of cinema mode');

    // 5) A live stream only plays at normal speed: say so instead of showing a speed that won't happen.
    yt.state.rates = [1];
    await act(async () => { await ctx.player.playNow(LIVE); });
    await until(() => ctx.player.current?.id === LIVE.id && ctx.player.status === 'playing', 'the live video');
    await key('ArrowRight', { shiftKey: true });
    await until(() => host.querySelector('.player-osd[data-on]')?.textContent === 'Normal speed only', 'the normal-speed-only hint');
    delete yt.state.rates;

    await act(async () => { root.unmount(); });
    host.remove();
    delete document.fullscreenElement;
    delete HTMLElement.prototype.requestFullscreen;
    delete document.exitFullscreen;
  });
});

// ---------------------------------------------------------------------------------------------
// Reload: the last video waits where it was (default), or carries on by itself (setting on).
// If the browser blocks sound on a fresh page, it plays muted until the first key / click.
// ---------------------------------------------------------------------------------------------
describe('continue playing on reload', () => {
  it('waits, ready where it was, without streaming anything (the default)', async () => {
    const { queueRepo } = await import('@/features/queue/queueRepo');
    const { historyRepo } = await import('@/features/history/historyRepo');
    const last = { ...VIDEO, id: 'cuedvideo1a', title: 'Waiting for me' };
    await db.open();
    await Promise.all([db.queue.clear(), db.history.clear(), db.settings.clear()]);
    await historyRepo.upsert(last);
    localStorage.setItem('calmplay-resume', JSON.stringify({ video: last, positionSec: 125 }));
    const [loads, cues, plays] = [yt.calls.load, yt.calls.cue, yt.calls.play];

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    await until(() => yt.calls.cue > cues, 'the last video to be cued');
    await flush(100);
    expect([yt.calls.load, yt.calls.play]).toEqual([loads, plays]); // nothing plays by itself
    expect(ctx.player.status).toBe('cued');
    expect(ctx.ui.mainView).toBe('home');
    expect(host.querySelector('[data-player-slot]').dataset.mode).toBe('mini');
    expect((await queueRepo.all()).map((r) => r.videoId)).toEqual([last.id]); // its row, on top

    // Play → it carries on, and that isn't a new play in History.
    await act(async () => { ctx.player.togglePlay(); });
    expect(yt.calls.play).toBe(plays + 1);
    await act(async () => { yt.state.player.opts.events.onStateChange({ data: 1 }); });
    await until(() => ctx.player.status === 'playing', 'it to play');
    expect((await historyRepo.all())[0].playCount).toBe(1);

    // The quality YouTube streams in shows under the player, whatever was picked in its ⚙ menu.
    await act(async () => { ctx.ui.openPlayer(); });
    await act(async () => { yt.state.player.opts.events.onPlaybackQualityChange({ data: 'tiny' }); });
    expect(host.querySelector('[data-quality]').textContent).toContain('144p');

    await act(async () => { root.unmount(); });
    host.remove();
  });

  it('switched on: starts the last video from where it was, and handles blocked sound', async () => {
    const { queueRepo } = await import('@/features/queue/queueRepo');
    const { historyRepo } = await import('@/features/history/historyRepo');
    const last = { ...VIDEO, id: 'resumevideo', title: 'Where I left off' };
    await db.open();
    await Promise.all([db.queue.clear(), db.history.clear(), db.settings.clear()]);
    await historyRepo.upsert(last); // played once before the reload
    await settingsRepo.set('resumeOnStart', true);
    await settingsRepo.set('resume', { video: last, positionSec: 125 });
    const loadsBefore = yt.state.loadArgs.length;
    const cuesBefore = yt.calls.cue;
    yt.state.muted = false;

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    await until(() => yt.state.loadArgs.length > loadsBefore, 'the last video to load');
    expect(yt.state.loadArgs.at(-1)).toEqual({ videoId: last.id, startSeconds: 125 }); // played, not cued
    expect(yt.calls.cue).toBe(cuesBefore);
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === last.id, 'it to play');
    expect((await queueRepo.all()).map((r) => r.videoId)).toEqual([last.id]); // in the queue as Playing
    expect((await historyRepo.all())[0].playCount).toBe(1); // carrying on is not a new play
    // The saved place moved out of the settings table (writing it there every 5 s re-rendered
    // the whole app) into its own localStorage key.
    expect(await db.settings.get('resume')).toBe(undefined);
    expect(JSON.parse(localStorage.getItem('calmplay-resume'))).toMatchObject({ video: { id: last.id }, positionSec: 125 });

    // The browser blocks sound on this fresh page → plays muted, then sound on at the first key.
    const plays = yt.calls.play;
    await act(async () => { yt.state.player.opts.events.onAutoplayBlocked(); });
    expect(yt.state.muted).toBe(true);
    expect(yt.calls.play).toBe(plays + 1);
    expect(ctx.player.note?.text).toContain('Playing without sound');
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true })); });
    expect(yt.state.muted).toBe(false);
    expect(ctx.player.note).toBe(null);

    await act(async () => { root.unmount(); });
    host.remove();
  });
});

describe('nothing really playing, and no connection', () => {
  const vid = (id, title) => ({ ...VIDEO, id: id.padEnd(11, 'o'), title });
  async function open() {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    return { host, close: async () => { await act(async () => { root.unmount(); }); host.remove(); } };
  }

  it('a pasted link plays when the last video only waits; it joins the queue while one plays', async () => {
    const { historyRepo } = await import('@/features/history/historyRepo');
    const { queueRepo } = await import('@/features/queue/queueRepo');
    const last = vid('waits', 'Waiting');
    await db.open();
    await Promise.all([db.queue.clear(), db.history.clear(), db.settings.clear()]);
    await historyRepo.upsert(last);
    localStorage.setItem('calmplay-resume', JSON.stringify({ video: last, positionSec: 60 }));
    const realFetch = globalThis.fetch; // the API knows every video asked for
    globalThis.fetch = vi.fn(async (u) => ({
      ok: true, status: 200, statusText: 'OK', headers: { get: () => null },
      json: async () => ({ items: decodeURIComponent(String(u).split('ids=')[1] || '').split(',').filter(Boolean).map((id) => ({ ...VIDEO, id, title: `Pasted ${id}` })), notFound: [] }),
    }));
    const { close } = await open();
    await until(() => ctx.player.status === 'cued', 'the last video to wait');
    const paste = (id) => act(async () => {
      const e = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'clipboardData', { value: { getData: () => `https://youtu.be/${id}` } });
      document.body.dispatchEvent(e);
    });
    await paste('pastedlink1');
    await until(() => ctx.player.current?.id === 'pastedlink1' && ctx.player.status === 'playing', 'the pasted link to play');
    expect(ctx.ui.mainView).toBe('player');
    await paste('pastedlink2');
    await until(async () => (await queueRepo.all()).some((r) => r.videoId === 'pastedlink2'), 'the second one in the queue');
    expect(ctx.player.current.id).toBe('pastedlink1');
    await close();
    globalThis.fetch = realFetch;
  });

  it('says so instead of loading for ever, and carries on by itself once back online', async () => {
    await db.open();
    await Promise.all([db.queue.clear(), db.history.clear(), db.settings.clear()]);
    yt.state.offline = true;
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { host, close } = await open();
    await act(async () => { await ctx.player.playNow(vid('offline', 'Offline one')); });
    await flush(2700); // FRAME_READY_OFFLINE_MS
    expect(ctx.player.status).toBe('error');
    const alert = host.querySelector('section[aria-label="Now playing"] [role="alert"]');
    expect([...alert.querySelectorAll('button')].map((b) => b.textContent)).toContain('Try again');

    yt.state.offline = false;
    online.mockRestore();
    const players = yt.calls.players;
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await until(() => ctx.player.status === 'playing', 'it to play once online');
    expect(yt.calls.players).toBe(players + 1); // a new player: the one built offline never works
    expect(yt.state.loaded.at(-1)).toBe('offline'.padEnd(11, 'o'));
    expect(ctx.player.error).toBe(null);
    await close();
  });
});

describe('under the video on phones and tablets', () => {
  it('Up next, Recent, More and the rail’s Queue button; Back closes the sheet', async () => {
    const { queueRepo } = await import('@/features/queue/queueRepo');
    const click = (el) => act(async () => { el.click(); });
    const vid = (id, title) => ({ ...VIDEO, id: id.padEnd(11, 'u'), title });
    await db.open();
    await Promise.all(db.tables.map((t) => t.clear()));
    await queueRepo.addMany([vid('ua', 'Under A'), vid('ub', 'Under B'), vid('uc', 'Under C')]);
    await resizeTo(820, 1180); // a tablet held upright: the panel is a sheet here
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    const [a] = await queueRepo.all();
    await act(async () => { await ctx.player.playFromQueue(a.id); });
    await until(() => ctx.player.status === 'playing', 'A to play');

    const sheet = host.querySelector('.side-sheet');
    const open = () => sheet.hasAttribute('data-open');
    const upNext = host.querySelector('.up-next-main');
    await until(() => upNext.textContent.includes('Under B'), 'the next video in the card');
    expect(upNext.textContent).toContain('2 in queue');
    expect(open()).toBe(false);
    await click(upNext);
    await until(open, 'the queue as a sheet');
    expect(ctx.ui.panelView).toBe('queue');
    await act(async () => { window.history.back(); });
    await until(() => !open(), 'Back to close the sheet');
    expect(ctx.ui.mainView).toBe('player'); // only the sheet

    await click(host.querySelector('.up-next-recent'));
    await until(() => open() && ctx.ui.panelView === 'recent', 'Recent as a sheet');
    await act(async () => { ctx.ui.setSheetOpen(false); });

    // Notes, then Queue: the queue has the sheet to itself (Notes stayed on top of it).
    await click(host.querySelector('.np-notes'));
    await until(() => host.querySelector('#notes-title'), 'Notes');
    await act(async () => { ctx.ui.setSheetOpen(false); });
    await click(host.querySelector('nav[data-rail] button[aria-label^="Queue"]'));
    await until(open, 'the sheet from the rail');
    expect(host.querySelector('#notes-title')).toBe(null);
    await act(async () => { ctx.ui.setSheetOpen(false); });

    // More: what's needed less often.
    const more = host.querySelector('.np-more > button');
    await click(more);
    expect([...host.querySelectorAll('.np-more [role="menuitem"]')].map((m) => m.textContent)).toEqual(['Mini player', 'Copy link', 'Open on YouTube']);
    await act(async () => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect(host.querySelector('.np-more [role="menu"]')).toBe(null);
    expect(ctx.ui.mainView).toBe('player'); // Esc closed only the menu
    await click(more);
    await click(host.querySelector('.np-more [role="menuitem"]'));
    expect(ctx.ui.mainView).toBe('home');
    expect(host.querySelector('[data-player-slot]').dataset.mode).toBe('mini');

    await resizeTo(1024, 768);
    await act(async () => { root.unmount(); });
    host.remove();
  });
});

// ---------------------------------------------------------------------------------------------
// Background play: a hidden tab throttles timers (often to ≥ 1s, sometimes a minute) and never
// runs requestAnimationFrame. We simulate that by dropping every timer longer than 50ms and every
// rAF while the tab is "hidden": the queue must still advance straight from the player's events.
// ---------------------------------------------------------------------------------------------
describe('background play', () => {
  const realSetTimeout = globalThis.setTimeout;
  const realRaf = globalThis.requestAnimationFrame;
  let visibility = 'visible';
  const setVisibility = async (v) => {
    visibility = v;
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  };
  const ytEvent = (data) => act(async () => { yt.state.player.opts.events.onStateChange({ data }); });
  const ytError = (code) => act(async () => { yt.state.player.opts.events.onError({ data: code }); });
  const lastLoaded = () => yt.state.loaded[yt.state.loaded.length - 1];
  const vid = (id, title) => ({ ...VIDEO, id: id.padEnd(11, 'x'), title });

  beforeAll(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => visibility === 'hidden' });
    globalThis.setTimeout = (fn, ms = 0, ...args) => (visibility === 'hidden' && ms > 50 ? 0 : realSetTimeout(fn, ms, ...args));
    globalThis.requestAnimationFrame = (fn) => (visibility === 'hidden' ? 0 : (realRaf ? realRaf(fn) : realSetTimeout(fn, 16)));
  });
  afterAll(() => {
    globalThis.setTimeout = realSetTimeout;
    globalThis.requestAnimationFrame = realRaf;
    delete document.visibilityState;
    delete document.hidden;
  });

  it('keeps the queue going while the tab is hidden, and waits again when the setting is off', async () => {
    const { queueRepo } = await import('@/features/queue/queueRepo');
    await db.open();
    await Promise.all([db.queue.clear(), db.history.clear(), db.settings.clear()]);
    const [A, B, C, D] = [vid('aaaa', 'First'), vid('bbbb', 'Second'), vid('cccc', 'Third'), vid('dddd', 'Fourth')];
    await queueRepo.addMany([B, C, D]);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    await flush();
    await act(async () => { ctx.player.playNow(A); });
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === A.id, 'the first video');

    // ---- tab hidden: when the first video ends, the second starts on its own ----
    await setVisibility('hidden');
    await ytEvent(0);
    await until(() => lastLoaded() === B.id, 'the second video to load in the background');
    expect(ctx.player.pendingAdvance).toBe(false);
    expect(ctx.player.note?.text ?? '').not.toContain('Queue paused');
    await until(() => ctx.player.status === 'playing', 'the second video to play');

    // ---- a video that can't play is skipped right away (no 600ms timer any more) ----
    await ytError(150);
    await until(() => lastLoaded() === C.id, 'the third video after a skip');
    // the broken one is gone; C is on (marked Playing) and D waits
    expect((await queueRepo.all()).map((r) => r.videoId)).toEqual([C.id, D.id]);

    // ---- safety net: the browser leaves it cued → playVideo() once, never in a loop ----
    await until(() => ctx.player.status === 'playing', 'the third video to play');
    const plays = yt.calls.play;
    await ytEvent(5);
    expect(yt.calls.play).toBe(plays + 1);
    await ytEvent(5);
    await ytEvent(-1);
    expect(yt.calls.play).toBe(plays + 1);

    // ---- back in the tab and it is still not playing → playVideo() ----
    yt.state.ytState = 5;
    await setVisibility('visible');
    expect(yt.calls.play).toBe(plays + 2);
    yt.state.ytState = 1;

    // ---- setting OFF: the old calm behaviour, the queue waits for the tab ----
    await act(async () => { await settingsRepo.set('backgroundPlay', false); });
    await flush();
    await setVisibility('hidden');
    await ytEvent(0);
    await flush();
    expect(lastLoaded()).toBe(C.id); // D did not start
    expect(ctx.player.pendingAdvance).toBe(true);
    expect(ctx.player.note?.text).toContain('Queue paused');
    await setVisibility('visible');
    await until(() => lastLoaded() === D.id, 'the fourth video once the tab is back');

    // ---- loop queue + background: it keeps cycling ----
    await act(async () => {
      await settingsRepo.set('backgroundPlay', true);
      await settingsRepo.set('loopQueue', true);
    });
    await until(() => ctx.player.status === 'playing', 'the fourth video to play');
    await setVisibility('hidden');
    const loadsBefore = yt.state.loaded.length;
    await ytEvent(0);                                   // D ends → goes to the back and comes round again
    await until(() => yt.state.loaded.length === loadsBefore + 1, 'the loop to restart');
    expect(lastLoaded()).toBe(D.id);
    await until(() => ctx.player.status === 'playing', 'the looped video to play');
    await ytEvent(0);
    await until(() => yt.state.loaded.length === loadsBefore + 2, 'the loop to keep cycling');

    await setVisibility('visible');
    await act(async () => { root.unmount(); });
    host.remove();
  });
});

// ---------------------------------------------------------------------------------------------
// Fixes: "Next" follows the queue order after a shuffle / drag; Space pauses while loading;
// on the History / Settings pages ↑ ↓ scroll and Space works on controls reached with Tab.
// New: sleep timer, lock screen / media keys (Media Session).
// ---------------------------------------------------------------------------------------------
describe('queue order, keys on pages, sleep timer and media keys', () => {
  it('works together', async () => {
    const { queueRepo } = await import('@/features/queue/queueRepo');
    const vid = (id, title) => ({ ...VIDEO, id: id.padEnd(11, 'q'), title });
    const [A, B, C, D] = [vid('orda', 'Order A'), vid('ordb', 'Order B'), vid('ordc', 'Order C'), vid('ordd', 'Order D')];
    const ended = () => act(async () => { yt.state.player.opts.events.onStateChange({ data: 0 }); });
    const lastLoaded = () => yt.state.loaded[yt.state.loaded.length - 1];
    const key = (k, opts = {}, target = window) => act(async () => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k === ' ' ? 'Space' : undefined, bubbles: true, cancelable: true, ...opts }));
      target.dispatchEvent(new KeyboardEvent('keyup', { key: k, code: k === ' ' ? 'Space' : undefined, bubbles: true, cancelable: true, ...opts }));
    });

    // A stand-in for the browser's Media Session (lock screen, notification, media keys).
    const handlers = {};
    const session = { metadata: null, playbackState: 'none', setActionHandler: (a, fn) => { handlers[a] = fn; }, setPositionState: () => {} };
    Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: session });
    window.MediaMetadata = class { constructor(m) { Object.assign(this, m); } };

    await db.open();
    await Promise.all([db.queue.clear(), db.history.clear(), db.settings.clear()]);
    await queueRepo.addMany([A, B, C, D]);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    await until(() => host.querySelectorAll('aside li').length === 4, 'the queue to show 4 rows');

    // ---- 1. Play A (top row), then drag it to 3rd place: Next must be D (the row after A NOW),
    // not B (the row after where A was when it started).
    const rows = await queueRepo.all();
    await act(async () => { await ctx.player.playFromQueue(rows[0].id); });
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === A.id, 'A to play');
    await act(async () => { await queueRepo.reorder([rows[1].id, rows[2].id, rows[0].id, rows[3].id]); });
    await until(() => [...host.querySelectorAll('aside li')].some((li) => li.textContent.includes('Next') && li.textContent.includes('Order D')), 'D marked Next');
    await ended();
    await until(() => lastLoaded() === D.id, 'D (the row after A in the new order)');
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === D.id, 'D to play');

    // Media Session: title + channel on the lock screen, and its buttons drive the player.
    await until(() => session.metadata?.title === 'Order D', 'the lock-screen title');
    expect(session.metadata.artist).toBe('Test channel');
    expect(session.playbackState).toBe('playing');
    const pauses = yt.calls.pause;
    await act(async () => { handlers.pause(); });
    expect(yt.calls.pause).toBe(pauses + 1);
    await act(async () => { handlers.seekforward({}); });
    expect(yt.state.seeks.at(-1)).toBe(52); // fake time 42 + 10
    const loads = yt.state.loaded.length;
    await act(async () => { handlers.nexttrack(); });
    await until(() => yt.state.loaded.length === loads + 1, 'the media key Next');
    await until(() => ctx.player.status === 'playing', 'the next video to play');

    // ---- 2. Space pauses while the video is still buffering / loading (it used to "play").
    await act(async () => { yt.state.player.opts.events.onStateChange({ data: 3 }); });
    expect(ctx.player.status).toBe('buffering');
    let p = yt.calls.pause;
    await key(' ');
    expect(yt.calls.pause).toBe(p + 1);
    // Still loading, and YouTube starts it anyway: paused again, once.
    p = yt.calls.pause;
    await act(async () => {
      await ctx.player.playNow(vid('ordx', 'Order X'));
      ctx.player.togglePlay();
    });
    // one pause right away, one more the moment it started anyway — and no more than that
    await until(() => yt.calls.pause === p + 2, 'the early pause to hold when it starts');
    await flush();
    expect(yt.calls.pause).toBe(p + 2);

    // ---- 3. Settings page: ↑ / ↓ scroll the page instead of changing the volume ...
    await act(async () => { ctx.ui.openSettings(); });
    await until(() => host.querySelector('[role="switch"]'), 'the Settings page');
    yt.state.volume = 50;
    const down = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    await act(async () => { host.querySelector('main').dispatchEvent(down); });
    expect(yt.state.volume).toBe(50);
    expect(down.defaultPrevented).toBe(false); // left to the browser → it scrolls
    // ... and Space on a switch reached with Tab flips the switch, not the video.
    const sw = host.querySelector('[role="switch"]');
    const before = sw.getAttribute('aria-checked');
    p = yt.calls.pause + yt.calls.play;
    await key('Tab');
    sw.focus();
    await act(async () => {
      sw.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
      sw.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
      sw.click(); // what the browser does for Space on a focused button
    });
    await until(() => sw.getAttribute('aria-checked') !== before, 'the switch to flip');
    expect(yt.calls.pause + yt.calls.play).toBe(p);
    // After a CLICK (pointer) Space is the player's again.
    await act(async () => { sw.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })); });
    await key(' ', {}, sw);
    expect(yt.calls.pause + yt.calls.play).toBe(p + 1);
    await key('Escape');
    await until(() => !host.querySelector('[role="switch"]'), 'back to the player');

    // ---- Captions: C turns them on (and keeps them on for the next video), C again off;
    // Shift + C copies the link instead.
    yt.state.modules.length = 0;
    await key('c');
    await until(() => yt.state.captionTrack?.languageCode === 'en', 'captions on, in the browser language');
    expect(yt.state.modules).toContain('load captions');
    await until(() => host.querySelector('[aria-label="Captions"]')?.getAttribute('aria-pressed') === 'true', 'the CC button on');
    await key('C', { shiftKey: true });
    await until(() => /copy the link|Link copied/.test(document.querySelector('.cp-toast-title')?.textContent ?? ''), 'Shift + C copying the link');
    // A plain toast is a small pill as wide as its text, without a close button.
    const copied = document.querySelector('.cp-toast');
    if (/Link copied/.test(copied.textContent)) {
      expect(copied.hasAttribute('data-card')).toBe(false);
      expect(copied.querySelector('[aria-label="Dismiss"]')).toBe(null);
    }
    expect(yt.state.modules).not.toContain('unload captions');
    yt.state.modules.length = 0;
    await act(async () => { await ctx.player.playNow(vid('ordc2', 'Order C2')); });
    await until(() => ctx.player.current?.id === 'ordc2qqqqqq' && yt.state.modules.includes('load captions'), 'captions on the next video too');
    await key('c');
    await until(() => yt.state.modules.includes('unload captions'), 'captions off');
    expect(await settingsRepo.get('captions')).toBe(false);
    // …and off once more a moment later: YouTube may have switched them back on by itself
    // (we can't read what it shows), so the CC button and the screen keep agreeing.
    yt.state.modules.length = 0;
    await until(() => yt.state.modules.includes('unload captions'), 'captions off again, a moment later');
    expect(yt.state.modules).not.toContain('load captions');

    // ---- 4. Sleep timer: "end of this video" → nothing follows; time → pauses when it's due.
    await act(async () => { await ctx.player.playNow(vid('ordy', 'Order Y')); });
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === 'ordyqqqqqqq', 'Y to play');
    const sleepBtn = () => host.querySelector('button[aria-haspopup="menu"]');
    await act(async () => { sleepBtn().click(); });
    const item = [...host.querySelectorAll('[role="menuitemradio"]')].find((b) => b.textContent === 'End of this video');
    await act(async () => { item.click(); });
    expect(ctx.player.sleep).toEqual({ atEnd: true });
    expect(sleepBtn().getAttribute('aria-pressed')).toBe('true');
    const loadsAtEnd = yt.state.loaded.length;
    await ended();
    await flush();
    expect(yt.state.loaded.length).toBe(loadsAtEnd); // the queue did not go on
    expect(ctx.player.note?.text).toContain('Sleep timer');
    expect(ctx.player.sleep).toBe(null);

    await act(async () => { await ctx.player.playNow(vid('ordz', 'Order Z')); });
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === 'ordzqqqqqqq', 'Z to play');
    await act(async () => { ctx.player.setSleepTimer(15); });
    expect(host.querySelector('.ib-count').textContent).toBe('15m');
    const realNow = Date.now;
    Date.now = () => realNow() + 16 * 60_000; // 16 minutes later (e.g. the tab was asleep)
    p = yt.calls.pause;
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    Date.now = realNow;
    expect(yt.calls.pause).toBe(p + 1);
    expect(ctx.player.sleep).toBe(null);
    expect(ctx.player.note?.text).toContain('Sleep timer: paused');

    await act(async () => { root.unmount(); });
    host.remove();
    delete navigator.mediaSession;
    delete window.MediaMetadata;
  }, 20_000);
});

describe('play next, paste anywhere, drop a link and "Ends at"', () => {
  it('works together', async () => {
    const { queueRepo } = await import('@/features/queue/queueRepo');
    const vid = (id, title) => ({ ...VIDEO, id: id.padEnd(11, 'p'), title });
    const [A, B] = [vid('pna', 'Next A'), vid('pnb', 'Next B')];
    const url = (id) => `https://www.youtube.com/watch?v=${id.padEnd(11, 'p')}`;
    const titles = async () => (await queueRepo.all()).map((r) => r.title);

    // The API knows every video asked for (title "Pasted <id>").
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (u) => {
      const ids = decodeURIComponent(String(u).split('ids=')[1] || '').split(',').filter(Boolean);
      return {
        ok: true, status: 200, statusText: 'OK', headers: { get: () => null },
        json: async () => ({ items: ids.map((id) => ({ ...VIDEO, id, title: `Pasted ${id.slice(0, 3)}` })), notFound: [] }),
      };
    });

    await db.open();
    await Promise.all([db.queue.clear(), db.history.clear(), db.settings.clear()]);
    await queueRepo.addMany([A, B]);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    await until(() => host.querySelectorAll('aside li').length === 2, 'the queue to show 2 rows');
    const rows = await queueRepo.all();
    await act(async () => { await ctx.player.playFromQueue(rows[0].id); });
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === A.id, 'A to play');

    // ---- Ctrl+V outside a text box: the link plays next (default), right after A.
    const paste = (text, target = document.body) => act(async () => {
      const e = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'clipboardData', { value: { getData: () => text } });
      target.dispatchEvent(e);
    });
    await paste(url('pnx'));
    await until(async () => (await titles()).join() === 'Next A,Pasted pnx,Next B', 'X after A');
    expect(ctx.player.current.id).toBe(A.id); // still playing A

    // A paste inside a text box is left to the box.
    const search = host.querySelector('#search-input');
    search.focus();
    await paste(url('pnq'), search);
    await flush();
    expect(await titles()).toHaveLength(3);
    search.blur();

    // ---- "Add to end" in Settings: a dropped link goes to the end.
    await act(async () => { await settingsRepo.set('queueAddMode', 'end'); });
    const drag = (type, text) => act(async () => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'dataTransfer', {
        value: { types: ['text/uri-list', 'text/plain'], getData: (t) => (t === 'text/uri-list' ? `${text}\n` : text), dropEffect: 'none' },
      });
      document.body.dispatchEvent(e);
    });
    await drag('dragover', url('pny'));
    expect(document.querySelector('.drop-veil')).not.toBe(null);
    await drag('drop', url('pny'));
    expect(document.querySelector('.drop-veil')).toBe(null);
    await until(async () => (await titles()).join() === 'Next A,Pasted pnx,Next B,Pasted pny', 'Y at the end');

    // ---- "Ends at": 213 s long, at 42 s → 2:51 left; at 1.25× → 2:16 left.
    await until(() => host.querySelector('.ends-at')?.textContent.includes('2:51 left'), 'Ends at with 2:51 left');
    await act(async () => { ctx.player.changeSpeed(1); });
    await until(() => host.querySelector('.ends-at')?.textContent.includes('2:16 left'), 'Ends at following the speed');
    expect(host.querySelector('.ends-at-rate').textContent).toBe('1.25×');

    await act(async () => { root.unmount(); });
    host.remove();
    globalThis.fetch = realFetch;
  }, 20_000);
});

describe('playlists, the Library, multi-select and the mini player (I)', () => {
  it('works together', async () => {
    const { queueRepo } = await import('@/features/queue/queueRepo');
    const { playlistRepo } = await import('@/features/playlists/playlistRepo');
    const { historyRepo } = await import('@/features/history/historyRepo');
    const vid = (id, title) => ({ ...VIDEO, id: id.padEnd(11, 'l'), title });
    const [A, B, C] = [vid('pla', 'List A'), vid('plb', 'List B'), vid('plc', 'List C')];
    const click = (el) => act(async () => { el.click(); });
    const byText = (sel, text) => [...document.querySelectorAll(sel)].find((el) => el.textContent.includes(text));
    const key = (k, opts = {}) => act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts }));
    });

    // jsdom may lack <dialog> modal support: a minimal stand-in.
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute('open', ''); };
      HTMLDialogElement.prototype.close = function close() { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
    }

    await db.open();
    await Promise.all(db.tables.map((t) => t.clear()));
    await historyRepo.upsert(B);
    await historyRepo.upsert(C);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    await act(async () => { await ctx.player.playNow(A); });
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === A.id, 'A to play');

    // ---- Save under the video → no playlists yet → name the first one → saved.
    const saveBtn = () => host.querySelector('section[aria-label="Now playing"] button[title^="Save to playlist"]');
    expect(saveBtn().textContent).toBe('Save');
    await click(saveBtn());
    await until(() => document.querySelector('#new-playlist-name'), 'the new playlist form');
    const input = document.querySelector('#new-playlist-name');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Evening mix');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { input.form.requestSubmit(); });
    await until(async () => (await playlistRepo.all()).length === 1, 'the playlist to exist');
    const [list] = await playlistRepo.all();
    expect(list.name).toBe('Evening mix');
    expect((await playlistRepo.items(list.id)).map((i) => i.videoId)).toEqual([A.id]);
    await until(() => saveBtn().textContent === 'Saved', 'the Save button to say Saved');
    expect(ctx.ui.saveVideos).toBe(null);

    // ---- Shift + S opens the dialog again: the playlist is ticked; a click takes it out.
    await key('S', { shiftKey: true });
    await until(() => document.querySelector('ul[aria-label="Your playlists"] [role="checkbox"]'), 'the playlist list');
    const tick = document.querySelector('ul[aria-label="Your playlists"] [role="checkbox"]');
    expect(tick.getAttribute('aria-checked')).toBe('true');
    await click(tick);
    await until(async () => (await playlistRepo.items(list.id)).length === 0, 'A out of the playlist');
    await click(tick);
    await until(async () => (await playlistRepo.items(list.id)).length === 1, 'A back in');
    await act(async () => { ctx.ui.closeSave(); });

    // ---- Library → History: select B and C, save both to the playlist.
    await key('h');
    await until(() => host.querySelector('#library-title'), 'the Library');
    const lib = host.querySelector('#library-panel');
    await until(() => lib.querySelector('button[aria-label="Select videos"]'), 'the history list');
    await click(lib.querySelector('button[aria-label="Select videos"]'));
    expect(lib.querySelector('[role="toolbar"]').textContent).toContain('Select videos');
    await click(lib.querySelector('[role="toolbar"] [role="checkbox"]')); // select all
    expect(lib.querySelector('[role="toolbar"]').textContent).toContain('3 selected');
    await click(lib.querySelector('[role="toolbar"] button[aria-label="Save to playlist"]'));
    await until(() => document.querySelector('ul[aria-label="Your playlists"] [role="checkbox"]'), 'the dialog for 3 videos');
    const mixed = document.querySelector('ul[aria-label="Your playlists"] [role="checkbox"]');
    expect(mixed.getAttribute('aria-checked')).toBe('mixed'); // 1 of the 3 is in it
    await click(mixed);
    await until(async () => (await playlistRepo.items(list.id)).length === 3, 'B and C added');
    await act(async () => { ctx.ui.closeSave(); });
    expect(lib.querySelector('[role="toolbar"]')).toBe(null); // selection ended after the action

    // ---- Playlists tab → open it → Shuffle off, "Play all": first plays, the rest are up next.
    await click(host.querySelector('#library-tab-playlists'));
    await until(() => host.querySelector('button[aria-label="Open playlist Evening mix"]'), 'the playlist card');
    await click(host.querySelector('button[aria-label="Open playlist Evening mix"]'));
    await until(() => host.querySelector('#playlist-title')?.textContent === 'Evening mix', 'the playlist page');
    expect(host.querySelectorAll('#library-panel ol li').length).toBe(3);
    await click(byText('button', 'Play all'));
    await until(() => ctx.player.current?.id === A.id && ctx.player.status === 'playing', 'A to play from the playlist');
    // (History lists the newest first, so C was saved before B.)
    await until(async () => (await queueRepo.all()).map((r) => r.videoId).join() === [A.id, C.id, B.id].join(), 'C, B queued after A');

    // ---- I: the player goes mini and Home takes the space; I again: big.
    await key('i');
    await until(() => host.querySelector('#home-title'), 'the Home page');
    expect(host.querySelector('[data-player-slot]').dataset.mode).toBe('mini');
    await until(() => host.querySelector('section[aria-label="Up next in your queue"]')?.textContent.includes('List B'), 'Up next cards');
    await until(() => host.querySelector('section[aria-label="Your playlists"]')?.textContent.includes('Evening mix'), 'playlist cards');
    await key('i');
    await until(() => ctx.ui.mainView === 'player', 'back to the player');
    expect(host.querySelector('[data-player-slot]').dataset.mode).toBe('big');

    // ---- Queue: select two rows → remove them (Undo brings them back). Esc leaves selection.
    await act(async () => { ctx.ui.setView('queue'); });
    await until(() => host.querySelectorAll('aside li').length === 3, 'the queue rows');
    await click(host.querySelector('aside button[aria-label="Select videos"]'));
    const rowsEls = [...host.querySelectorAll('aside li .row')];
    await click(rowsEls[1]);
    await act(async () => { rowsEls[2].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })); });
    expect(host.querySelector('aside [role="toolbar"]').textContent).toContain('2 selected');
    await click(host.querySelector('aside [role="toolbar"] button[aria-label="Remove from queue"]'));
    await until(async () => (await queueRepo.all()).length === 1, 'two rows removed');
    await click(host.querySelector('aside button[aria-label="Select videos"]'));
    await key('Escape');
    expect(host.querySelector('aside [role="toolbar"]')).toBe(null);
    expect(ctx.ui.mainView).toBe('player');

    await act(async () => { root.unmount(); });
    host.remove();
  }, 20_000);
});

describe('chapters and "Mix for you"', () => {
  it('works together', async () => {
    const { historyRepo } = await import('@/features/history/historyRepo');
    const { queueRepo } = await import('@/features/queue/queueRepo');
    const click = (el) => act(async () => { el.click(); });
    const key = (k) => act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); });
    const CH = { ...VIDEO, id: 'chaptersvid', title: 'Talk with chapters', durationSec: 213 };
    const DESC = '0:00 Welcome\n0:30 Setup\n1:30 Deep dive\n3:00 Wrap up';

    // /videos answers with the description (a video played from history has none stored).
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (u) => {
      const ids = decodeURIComponent(String(u).split('ids=')[1] || '').split(',').filter(Boolean);
      return {
        ok: true, status: 200, statusText: 'OK', headers: { get: () => null },
        json: async () => ({ items: ids.map((id) => ({ ...VIDEO, id, title: id === CH.id ? CH.title : `V ${id}`, description: id === CH.id ? DESC : '' })), notFound: [] }),
      };
    });

    await db.open();
    await Promise.all(db.tables.map((t) => t.clear()));
    await settingsRepo.set('showSuggestions', false);
    for (const [i, ch] of ['North', 'North', 'South', 'East', 'West'].entries()) {
      await historyRepo.upsert({ ...VIDEO, id: `mixvideo${i}0`.padEnd(11, 'm'), title: `Mix ${i}`, channelTitle: ch });
    }
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    await act(async () => { await ctx.player.playNow({ ...CH }); }); // no description: fetched
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === CH.id, 'the chapters video to play');

    // ---- the chip under the title shows the chapter at 0:42 → "Setup"; Chapters button appears.
    await until(() => host.querySelector('.chapter-chip')?.textContent.includes('Setup'), 'the chapter chip');
    expect(host.querySelector('button[aria-label="Chapters"]')).not.toBe(null);

    // ---- O: Chapters on top of the side panel, the queue folded into a bar below.
    await key('o');
    await until(() => host.querySelector('#chapters-title'), 'the Chapters panel');
    const rows = () => [...host.querySelectorAll('ol[aria-label="Chapter list"] .chapter-row')];
    expect(rows().map((r) => r.textContent.replace(/\d+:\d+/g, '').trim())).toEqual(expect.arrayContaining([expect.stringContaining('Welcome')]));
    expect(rows()).toHaveLength(4);
    await until(() => rows()[1].getAttribute('aria-current') === 'true', 'Setup marked as playing');
    expect(host.querySelector('.panel-dock-bar').textContent).toContain('Queue');
    expect(host.querySelector('aside [role="tablist"]')).toBe(null);

    // click a chapter → the player jumps there
    const seeks = yt.state.seeks.length;
    await click(rows()[2]);
    expect(yt.state.seeks.slice(seeks)).toContain(90);

    // Sync switch, and the queue unfolds into the lower half (then folds again)
    const sync = host.querySelector('#chapters-title').closest('section').querySelector('[role="switch"]');
    expect(sync.getAttribute('aria-checked')).toBe('true');
    await click(sync);
    await until(() => sync.getAttribute('aria-checked') === 'false', 'sync off');
    await click(host.querySelector('.panel-dock-bar'));
    await until(() => host.querySelector('aside [role="tablist"]'), 'the queue tabs below the chapters');
    expect(host.querySelector('#chapters-title')).not.toBe(null);
    await click(host.querySelector('button[aria-label="Fold the queue into a bar"]'));
    await until(() => host.querySelector('.panel-dock-bar'), 'folded again');
    await key('o');
    await until(() => !host.querySelector('#chapters-title') && host.querySelector('aside [role="tablist"]'), 'chapters closed, tabs back');

    // ---- Mix for you: a slim bar; a scroll down opens it; Play mix plays one and queues the rest.
    await until(() => host.querySelector('section[aria-label="Mix for you"] .mix-bar'), 'the Mix bar');
    // jsdom has no layout: put the bar on screen (bottom of the window) for the check.
    host.querySelector('section[aria-label="Mix for you"]').getBoundingClientRect = () => ({ top: 700, bottom: 736, left: 0, right: 800, width: 800, height: 36 });
    await act(async () => { window.dispatchEvent(new WheelEvent('wheel', { deltaY: 120 })); });
    await until(() => host.querySelector('#mix-list'), 'the Mix opened by scrolling');
    expect(host.querySelectorAll('#mix-list article').length).toBe(5);
    expect(host.querySelector('#mix-list').textContent).toContain('Mix 0');
    await click([...host.querySelectorAll('section[aria-label="Mix for you"] button')].find((b) => b.textContent === 'Play mix'));
    await until(() => ctx.player.current?.id?.startsWith('mixvideo'), 'a mix video to play');
    await until(async () => (await queueRepo.all()).length >= 5, 'the rest of the mix queued');

    await act(async () => { root.unmount(); });
    host.remove();
    globalThis.fetch = realFetch;
  }, 20_000);
});

describe('similar videos under the player', () => {
  it('are the ones most like the video that plays, and change with it; Home keeps its own mix', async () => {
    const { historyRepo } = await import('@/features/history/historyRepo');
    const { queueRepo } = await import('@/features/queue/queueRepo');
    const vid = (id, title, channelTitle) => ({ ...VIDEO, id: id.padEnd(11, 's'), title, channelTitle });
    const YOGA = vid('yoga', 'Yoga for beginners', 'Calm Body');
    const REACT = vid('react', 'React hooks explained', 'Dev Talks');
    await db.open();
    await Promise.all(db.tables.map((t) => t.clear()));
    await settingsRepo.set('showSuggestions', true);
    for (const v of [
      YOGA, REACT, vid('yogab', 'Evening yoga stretch', 'Slow Flow'), vid('reactb', 'React state tutorial', 'Code School'),
      vid('food', 'Street food in Delhi', 'Food Trip'), vid('rain', 'Rain sounds', 'Sleepy'),
    ]) await historyRepo.upsert(v);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    await until(() => host.querySelector('section[aria-label="Mix for you"] #mix-list'), 'the mix on Home');
    const similar = () => host.querySelector('section[aria-label="Similar videos"]');
    const cards = () => [...similar().querySelectorAll('#mix-list article')].map((a) => a.textContent);
    expect(similar()).toBe(null);

    await act(async () => { await ctx.player.playNow(YOGA); });
    await until(() => similar() && cards()[0]?.includes('Evening yoga stretch'), 'the other yoga video on top');
    expect(cards()[0]).toContain('Similar: Yoga');
    expect(similar().querySelector('h2').textContent).toBe('Similar videos');
    await act(async () => { await ctx.player.playNow(REACT); });
    await until(() => cards()[0]?.includes('React state tutorial'), 'the other React video on top');
    expect(cards()).toHaveLength(5); // everything but the one playing: similar first, then the mix
    // queued: it leaves the list, the next one moves up
    await act(async () => { await queueRepo.addMany([vid('reactb', 'React state tutorial', 'Code School')]); });
    await until(() => !host.querySelector('#mix-list')?.textContent.includes('React state tutorial'), 'a queued video to leave the list');

    await act(async () => { await settingsRepo.set('showSuggestions', false); });
    await act(async () => { root.unmount(); });
    host.remove();
  });
});

describe('notes, stats and the phone gestures', () => {
  it('works together', async () => {
    const { watchRepo } = await import('@/features/stats/watchLog');
    const click = (el) => act(async () => { el.click(); });
    const key = (k, opts = {}) => act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts })); });
    const type = (el, text) => act(async () => {
      const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set;
      set.call(el, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const NV = { ...VIDEO, id: 'notesvideo1', title: 'Lecture with notes', channelId: 'UCnotes', channelTitle: 'Notes channel' };

    await db.open();
    await Promise.all(db.tables.map((t) => t.clear()));
    await resizeTo(1280, 800);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    await act(async () => { await ctx.player.playNow({ ...NV }); });
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === NV.id, 'the video to play');

    // ---- the watch log counted a play (time is added while it plays, every few seconds)
    await until(async () => (await db.watch.toArray()).some((r) => r.videoId === NV.id && r.plays === 1 && r.channelId === 'UCnotes'), 'a play in the watch log');

    // ---- Shift+N: Notes on top of the side panel, the queue folded below; the moment is 0:42
    await key('N', { shiftKey: true });
    await until(() => host.querySelector('#notes-title'), 'the Notes panel');
    expect(ctx.player.current.id).toBe(NV.id); // Shift+N is not "next video"
    expect(host.querySelector('.panel-dock-bar').textContent).toContain('Queue');
    const text = host.querySelector('#note-text');
    await act(async () => { text.focus(); });
    await type(host.querySelector('form[aria-label="New note"] input[aria-label="Topic"]'), 'Basics');
    await type(text, 'Remember this part');
    await until(() => host.querySelector('.note-stamp')?.textContent.includes('0:42'), 'the moment pinned');
    await act(async () => { text.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true })); });
    const items = () => [...host.querySelectorAll('ol[aria-label="Notes on this video"] .note-item')];
    await until(() => items().length === 1, 'the note saved');
    expect(items()[0].textContent).toContain('Remember this part');
    expect(items()[0].textContent).toContain('Basics');
    expect(text.value).toBe('');
    await until(() => host.querySelector('button[aria-label="Notes (1)"]'), 'the Notes button shows the count');
    const seeks = yt.state.seeks.length;
    await click(host.querySelector('button[aria-label="Jump to 0:42"]'));
    expect(yt.state.seeks.slice(seeks)).toContain(42);

    // edit in place
    await click(items()[0].querySelector('button[aria-label="Edit note"]'));
    const edit = host.querySelector('form[aria-label="Edit note"] textarea');
    await type(edit, 'Remember this part well');
    await act(async () => { edit.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true })); });
    await until(() => items()[0]?.textContent.includes('this part well'), 'the note edited');

    // ---- Library → Notes: every note by video, search, delete with undo
    await click([...host.querySelectorAll('button')].find((b) => b.textContent === 'All notes'));
    await until(() => host.querySelector('#library-tab-notes[aria-selected="true"]'), 'the Notes tab');
    await until(() => host.querySelector('#library-panel ul[aria-label="Notes by video"]'), 'notes by video');
    const panel = host.querySelector('#library-panel');
    expect(panel.textContent).toContain('Lecture with notes');
    expect(panel.textContent).toContain('this part well');
    await type(panel.querySelector('input[aria-label="Search notes"]'), 'nothing like it');
    await until(() => panel.textContent.includes('No notes match'), 'no match');
    await type(panel.querySelector('input[aria-label="Search notes"]'), 'PART');
    await until(() => panel.querySelector('ul[aria-label="Notes by video"]'), 'a match');
    await click(panel.querySelector('button[aria-label="Delete note"]'));
    await until(async () => (await db.notes.count()) === 0, 'the note deleted');
    await click(await (async () => { let b; await until(() => (b = [...document.querySelectorAll('button')].find((x) => x.textContent === 'Undo' && x.closest('li')?.textContent.includes('Note deleted'))), 'Undo'); return b; })());
    await until(async () => (await db.notes.count()) === 1, 'the note back');

    // ---- G: Stats — tiles, one column per day, the table view, 30 days
    await act(async () => {
      await watchRepo.add({ videoId: NV.id, channelId: 'UCnotes', seconds: 1500 });
      await watchRepo.add({ videoId: 'otherid0001', channelId: 'UCother', seconds: 300, plays: 1 });
    });
    await key('g');
    await until(() => host.querySelector('#stats-title'), 'the Stats page');
    await until(() => host.querySelectorAll('.viz-slot').length === 7, 'seven days');
    const tiles = host.querySelector('[aria-label="Summary"]').textContent;
    expect(tiles).toContain('30 min'); // 1500 + 300 seconds
    expect(tiles).toContain('Videos2');
    expect(host.querySelector('.viz-slot:last-child').getAttribute('aria-label')).toMatch(/30 min$/);
    expect(host.querySelector('ol[aria-label="Top channels"]').textContent).toContain('Notes channel');
    expect(host.querySelector('ol[aria-label="Most played videos"]').textContent).toContain('Lecture with notes');
    await click([...host.querySelectorAll('[role="radio"]')].find((b) => b.textContent === 'Table'));
    await until(() => host.querySelector('.viz-table'), 'the table view');
    expect(host.querySelectorAll('.viz-table tbody tr')).toHaveLength(7);
    await click([...host.querySelectorAll('[role="radio"]')].find((b) => b.textContent === 'Chart'));
    await click([...host.querySelectorAll('[role="radio"]')].find((b) => b.textContent === '30 days'));
    await until(() => host.querySelectorAll('.viz-slot').length === 30, 'thirty days');

    // ---- phones: Queue in the bottom bar opens the side panel as a sheet; Esc closes it
    await key('N', { shiftKey: true }); // notes closed again
    await until(() => !host.querySelector('#notes-title'), 'notes closed');
    await resizeTo(400, 800);
    const sheet = host.querySelector('.side-sheet');
    expect(sheet.hasAttribute('data-open')).toBe(false);
    await click(host.querySelector('nav[data-bottom-nav] button[aria-label^="Queue"]'));
    await until(() => sheet.hasAttribute('data-open'), 'the sheet open');
    await key('Escape');
    await until(() => !sheet.hasAttribute('data-open'), 'the sheet closed by Esc');
    expect(ctx.ui.mainView).toBe('stats'); // Esc closed only the sheet
    // drag the handle down to close it
    await click(host.querySelector('nav[data-bottom-nav] button[aria-label^="Queue"]'));
    await until(() => sheet.hasAttribute('data-open'), 'the sheet open again');
    const grab = host.querySelector('.sheet-grab');
    await pointer(grab, 'pointerdown', 200, 100);
    await pointer(grab, 'pointermove', 200, 260);
    await pointer(grab, 'pointerup', 200, 260);
    await until(() => !sheet.hasAttribute('data-open'), 'the sheet closed by dragging');
    // a finger anywhere on the sheet (here: the tabs) pulls it down too, following the finger
    const finger = async (el, type, y) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      const pt = { clientX: 200, clientY: y };
      Object.defineProperty(e, 'touches', { value: type === 'touchend' ? [] : [pt] });
      Object.defineProperty(e, 'changedTouches', { value: [pt] });
      await act(async () => { el.dispatchEvent(e); });
      return e;
    };
    await click(host.querySelector('nav[data-bottom-nav] button[aria-label^="Queue"]'));
    await until(() => sheet.hasAttribute('data-open'), 'the sheet open for the finger');
    const tabs = sheet.querySelector('[role="tablist"]');
    await finger(tabs, 'touchstart', 300);
    expect(document.documentElement.style.overflow).toBe('hidden'); // the page behind stays put
    await finger(tabs, 'touchmove', 320);
    expect(sheet.style.transform).toBe('translateY(20px)'); // under the finger from the first move
    await finger(tabs, 'touchmove', 380);
    expect(sheet.style.transform).toBe('translateY(80px)');
    await finger(tabs, 'touchend', 470);
    await until(() => !sheet.hasAttribute('data-open'), 'the sheet closed by the finger');
    expect(sheet.style.transform).toBe('');
    expect(document.documentElement.style.overflow).toBe(''); // the page scrolls again
    // a finger that moved is never a tap: the click the browser may still send is dropped
    // (on a queue row it started another video mid-way); a clean tap still works
    await click(host.querySelector('nav[data-bottom-nav] button[aria-label^="Queue"]'));
    await until(() => sheet.hasAttribute('data-open'), 'the sheet open for taps');
    const recentTab = [...sheet.querySelectorAll('[role="tab"]')].find((b) => b.textContent === 'Recent');
    const view = () => ctx.ui.panelView;
    const before = view();
    const fingerX = async (el, type, x, y) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      const pt = { clientX: x, clientY: y };
      Object.defineProperty(e, 'touches', { value: type === 'touchend' ? [] : [pt] });
      Object.defineProperty(e, 'changedTouches', { value: [pt] });
      await act(async () => { el.dispatchEvent(e); });
    };
    await fingerX(recentTab, 'touchstart', 200, 300);
    await fingerX(recentTab, 'touchmove', 240, 302);
    await fingerX(recentTab, 'touchend', 240, 302);
    await click(recentTab);
    expect(view()).toBe(before);
    await fingerX(recentTab, 'touchstart', 200, 300);
    await fingerX(recentTab, 'touchend', 200, 300);
    await click(recentTab);
    await until(() => view() === 'recent', 'a clean tap switches to Recent');
    await key('Escape');
    await until(() => !sheet.hasAttribute('data-open'), 'closed again');
    // a tablet's floating window made bigger while the sheet is open: the sheet closes and lets go
    // of the page (it used to stay locked — no scrolling — after the window grew)
    await click(host.querySelector('nav[data-bottom-nav] button[aria-label^="Queue"]'));
    await until(() => sheet.hasAttribute('data-open'), 'the sheet open before the window grows');
    expect(document.documentElement.style.overflow).toBe('hidden');
    await resizeTo(1100, 800);
    await until(() => !sheet.hasAttribute('data-open'), 'the sheet closed when the window grew');
    expect(document.documentElement.style.overflow).toBe('');
    await resizeTo(400, 800);

    // ---- phones: the mini player — swipe up = big player, swipe down = close, tap = big player
    const touch = () => host.querySelector('[data-mini-touch]');
    await until(() => touch(), 'the phone mini player touch area');
    await pointer(touch(), 'pointerdown', 100, 600);
    await pointer(touch(), 'pointermove', 102, 520);
    await pointer(touch(), 'pointerup', 102, 520);
    await until(() => ctx.ui.mainView === 'player', 'swiped up to the big player');
    await key('g');
    await until(() => touch(), 'mini again');
    await pointer(touch(), 'pointerdown', 100, 600);
    await pointer(touch(), 'pointerup', 100, 600);
    await until(() => ctx.ui.mainView === 'player', 'tapped to the big player');
    await key('g');
    await until(() => touch(), 'mini once more');
    await pointer(touch(), 'pointerdown', 100, 600);
    await pointer(touch(), 'pointermove', 101, 700);
    await pointer(touch(), 'pointerup', 101, 700);
    await until(() => host.querySelector('[data-player-slot]').dataset.mode === 'parked', 'swiped down: closed');
    expect(ctx.ui.mainView).toBe('stats');

    // ---- phones: the big player's grip — pull down = mini player over the last page, swipe up = full screen
    await act(async () => { ctx.ui.closePage(); });
    const grip = () => host.querySelector('[data-player-grip]');
    await until(() => grip(), 'the grip under the big video');
    const slot = host.querySelector('[data-player-slot]');
    await pointer(grip(), 'pointerdown', 200, 300);
    await pointer(grip(), 'pointermove', 200, 340);
    expect(slot.style.transform).toMatch(/^translate\(/); // follows the finger
    await pointer(grip(), 'pointermove', 200, 520);
    await pointer(grip(), 'pointerup', 200, 520);
    await until(() => ctx.ui.mainView === 'stats' && slot.dataset.mode === 'mini', 'pulled down: mini player over Stats');
    expect(slot.style.transform).toBe('');
    expect(grip()).toBe(null);
    await pointer(touch(), 'pointerdown', 100, 600);
    await pointer(touch(), 'pointerup', 100, 600);
    await until(() => grip(), 'big again');
    const stage = slot.querySelector('[data-stage]');
    stage.requestFullscreen = vi.fn(() => Promise.resolve());
    await pointer(grip(), 'pointerdown', 200, 300);
    await pointer(grip(), 'pointermove', 200, 250);
    await pointer(grip(), 'pointermove', 200, 180);
    await pointer(grip(), 'pointerup', 200, 180);
    expect(stage.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(ctx.ui.mainView).toBe('player');

    // ---- touch screens: on the video itself, once YouTube's controls have hidden — swipe up = full screen
    const { MINI_PLAYER } = await import('@/config/app');
    const idleMs = MINI_PLAYER.videoSwipeIdleMs;
    const realMatch = window.matchMedia;
    MINI_PLAYER.videoSwipeIdleMs = 40;
    window.matchMedia = (q) => ({ ...realMatch(q), matches: /coarse/.test(q) });
    try {
      await resizeTo(390, 845); // a re-render: the layer is for touch screens only
      const swipe = () => slot.querySelector('[data-video-swipe]');
      await until(() => swipe(), 'the swipe layer, a moment after the last touch while it plays');
      // a tap is YouTube's: the layer steps aside at once (the next tap reaches the video)
      await pointer(swipe(), 'pointerdown', 200, 150);
      await pointer(swipe(), 'pointerup', 200, 150);
      expect(swipe()).toBe(null);
      expect(stage.requestFullscreen).toHaveBeenCalledTimes(1);
      await until(() => swipe(), 'back after a while');
      await act(async () => { window.dispatchEvent(new Event('blur')); }); // a touch on YouTube's frame
      expect(swipe()).toBe(null);
      await until(() => swipe(), 'back again');
      await pointer(swipe(), 'pointerdown', 200, 200);
      await pointer(swipe(), 'pointermove', 200, 170);
      expect(stage.firstElementChild.style.transform).toMatch(/^translateY\(-/); // the picture lifts with the finger
      await pointer(swipe(), 'pointermove', 200, 120);
      await pointer(swipe(), 'pointerup', 200, 120);
      expect(stage.requestFullscreen).toHaveBeenCalledTimes(2);
    } finally {
      window.matchMedia = realMatch;
      MINI_PLAYER.videoSwipeIdleMs = idleMs;
    }

    await resizeTo(1280, 800);
    await act(async () => { root.unmount(); });
    host.remove();
  }, 30_000);
});

describe('cinema mode: light, glass controls, pause and "Up next"', () => {
  it('works together', async () => {
    const { queueRepo } = await import('@/features/queue/queueRepo');
    const click = (el) => act(async () => { el.click(); });
    const key = (k) => act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); });
    const root$ = document.documentElement;

    await db.open();
    await Promise.all(db.tables.map((t) => t.clear()));
    await settingsRepo.set('cinemaHideAfter', 1500);
    await resizeTo(1280, 800);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <UiProvider><PlayerProvider><App /><Probe /></PlayerProvider></UiProvider>
        </QueryClientProvider>,
      );
    });
    await act(async () => { await ctx.player.playNow({ ...VIDEO, id: 'cinemavid01' }); });
    await queueRepo.addMany([{ ...VIDEO, id: 'cinemanext1', title: 'The next film' }]);
    await until(() => ctx.player.status === 'playing', 'playing');

    // a dark room in every theme: the light theme switches to dark for cinema mode, and back after
    await act(async () => { await settingsRepo.set('theme', 'light'); });
    await until(() => root$.dataset.theme === 'light', 'the light theme');
    await key('t');
    await until(() => root$.dataset.theme === 'dark', 'cinema mode wearing the dark theme');
    await key('t');
    await until(() => root$.dataset.theme === 'light', 'the light theme back after cinema mode');
    await act(async () => { await settingsRepo.set('theme', 'dark'); });
    await key('t');
    // ambient glow: the wash on the room and the light around the screen — two tiny canvases the
    // glow engine paints from YouTube's stills (glowEngine.test.js covers the engine itself)
    await until(() => host.querySelector('.cinema-light .cinema-glow canvas') && host.querySelector('.cinema-light .cinema-ambient canvas'), 'the light around the screen');
    expect(host.querySelector('.cinema-glow canvas').width).toBe(12);
    expect(host.querySelector('.cinema-glow canvas').height).toBe(6);
    expect(host.querySelector('.cinema-light').dataset.state).toBe('playing');
    expect(host.querySelector('.cinema-backdrop').dataset.ambient).toBe('bright');
    expect(host.querySelector('.cinema-grain')).not.toBe(null);
    // the room's light stays outside the video frame…
    expect(host.querySelector('[data-stage] .cinema-light, [data-stage] .cinema-grain, [data-stage] .cinema-vignette')).toBe(null);
    // no screen sharing any more
    expect(host.querySelector('button[aria-label="Live light"]')).toBe(null);
    // …the film look (⚠ POLICY_REVIEW) is on the picture: grade, tone, vignette, grain; no bars by default
    const stage = host.querySelector('main [data-stage]');
    expect(stage.hasAttribute('data-film')).toBe(true);
    expect(stage.querySelectorAll('.film-look .film-tone, .film-look .film-vignette, .film-look .film-grain')).toHaveLength(3);
    expect(stage.querySelector('.film-bar')).toBe(null);
    await act(async () => { await settingsRepo.set('cinemaLetterbox', true); });
    await until(() => stage.querySelectorAll('.film-bar').length === 2, 'the letterbox bars');
    await act(async () => { await settingsRepo.set('cinemaLetterbox', false); await settingsRepo.set('cinemaFilmLook', false); });
    await until(() => !stage.hasAttribute('data-film') && !stage.querySelector('.film-vignette'), 'film look off');
    await act(async () => { await settingsRepo.set('cinemaFilmLook', true); });

    // the controls fade after the chosen time while playing…
    await until(() => root$.dataset.chrome === 'idle', 'the controls to fade');
    // …but never while paused: the room's lights come up and the bar says "Paused"
    await act(async () => { yt.state.player.opts.events.onStateChange({ data: 2 }); });
    await until(() => ctx.player.status === 'paused', 'paused');
    expect(host.querySelector('.cinema-light').dataset.state).toBe('paused'); // the glow dims to .5
    expect(root$.dataset.chrome).toBe(undefined);
    expect(root$.dataset.cinemaPaused).toBe('');
    await flush(1800);
    expect(root$.dataset.chrome).toBe(undefined);
    await act(async () => { yt.state.player.opts.events.onStateChange({ data: 1 }); });
    await until(() => root$.dataset.cinemaPaused === undefined, 'playing again');

    // F from cinema mode: YouTube's controls take over in full screen — nothing hides (the video
    // frame keeps the mouse); back from full screen, the fade cycle starts again.
    let fsEl = null;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fsEl });
    const fsChange = (el) => act(async () => { fsEl = el; document.dispatchEvent(new Event('fullscreenchange')); });
    await until(() => root$.dataset.chrome === 'idle', 'idle before full screen');
    await fsChange(stage);
    expect(root$.dataset.chrome).toBe(undefined);
    await flush(2100);
    expect(root$.dataset.chrome).toBe(undefined);
    await fsChange(null);
    await until(() => root$.dataset.chrome === 'idle', 'the fade again after full screen');
    delete document.fullscreenElement;

    // Settings → ambient light off: just the dark room
    await act(async () => { await settingsRepo.set('cinemaAmbient', 'off'); });
    await until(() => !host.querySelector('.cinema-glow') && !host.querySelector('.cinema-ambient'), 'no light');
    await act(async () => { await settingsRepo.set('cinemaAmbient', 'bright'); await settingsRepo.set('cinemaHideAfter', 2500); });

    // Esc leaves cinema mode (and the glow with it)
    await key('Escape');
    await until(() => root$.dataset.cinema === undefined && !host.querySelector('.cinema-light'), 'out of cinema mode');
    await act(async () => { root.unmount(); });
    host.remove();
  }, 30_000);
});
