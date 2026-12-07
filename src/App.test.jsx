import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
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
  const state = { iframe: null, player: null, loaded: [], loadArgs: [], ytState: 1, seeks: [], rate: 1, volume: 50, muted: false };
  class FakePlayer {
    constructor(mount, opts) {
      calls.players += 1;
      this.opts = opts;
      state.player = this;
      // Like the real API: the mount node is replaced by an iframe.
      state.iframe = document.createElement('iframe');
      mount.replaceWith(state.iframe);
      setTimeout(() => opts.events.onReady({ target: this }), 0);
    }
    loadVideoById({ videoId, startSeconds }) {
      calls.load += 1;
      state.loaded.push(videoId);
      state.loadArgs.push({ videoId, startSeconds });
      state.rate = 1; // like YouTube: every new video starts at normal speed
      setTimeout(() => this.opts.events.onStateChange({ data: 1 }), 0);
    }
    getPlayerState() { return state.ytState; }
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

    // ---- suggestions: hidden by default, the arrow button opens / closes them ----
    const sugButton = () => host.querySelector('section[aria-label="Suggestions"] button[aria-expanded]');
    expect(sugButton().getAttribute('aria-expanded')).toBe('false');
    expect(sugButton().textContent).toContain('Up next for you');
    expect(host.querySelector('#suggestions-list')).toBe(null);
    await act(async () => { sugButton().click(); });
    await until(() => host.querySelector('#suggestions-list'), 'suggestions to open');
    expect(sugButton().getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelector('section[aria-label="Suggestions"]').dataset.suggestions).toBe('open');
    untouched();
    await act(async () => { sugButton().click(); });
    await until(() => !host.querySelector('#suggestions-list'), 'suggestions to close');
    untouched();
    expect(yt.calls).toEqual(before);

    // ---- 1. open History (H): mini player at the saved position, still playing ----
    await press('h');
    await until(() => host.querySelector('#history-title'), 'the History page');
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
    expect(navButton('History').getAttribute('aria-current')).toBe('true');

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

    // ---- resize to a small phone: 60vw wide and re-clamped inside the window ----
    await resizeTo(420, 300);
    expect(dock.style.width).toBe(`${Math.round(420 * MINI_PLAYER.phoneWidthVw)}px`);
    expect(dock.style.left).toBe(`${420 - Math.round(420 * MINI_PLAYER.phoneWidthVw) - MINI_PLAYER.edgeGap}px`);
    await resizeTo(1024, 768);
    expect(dock.style.left).toBe(`${maxX}px`);

    // ---- 2. History → Settings (,): mini player stays where it is, still playing ----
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
    await until(() => host.querySelector('#history-title'), 'the History page again');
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
// Loop queue: played videos stay in the queue (marked "Playing"), Next moves down and wraps.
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

    // A ends → B, B ends → C, C ends → wraps to A. The queue never changes.
    for (const expected of [B.id, C.id, A.id]) {
      await ended();
      await until(() => lastLoaded() === expected, `${expected} to load`);
      await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === expected, `${expected} to play`);
      expect(await queueIds()).toEqual(ids);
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
    expect(await queueIds()).toEqual([A.id, B.id, C.id]); // B stays in place, marked Playing
    // the queue already says what comes next: C, not A
    await until(() => [...host.querySelectorAll('aside li')].some((li) => li.textContent.includes('Next') && li.textContent.includes('Queue C')), 'C marked Next');
    expect([...host.querySelectorAll('aside li')].find((li) => li.textContent.includes('Queue B')).textContent).toContain('Playing');

    await ended();
    await until(() => lastLoaded() === C.id, 'C (the row after B) to play next');
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === C.id, 'C to play');
    expect(await queueIds()).toEqual([A.id, C.id]); // B has played → gone; C on

    // Reached the bottom: the row above (A) still plays afterwards — nothing is lost.
    await ended();
    await until(() => lastLoaded() === A.id, 'A after reaching the bottom');
    await until(() => ctx.player.status === 'playing', 'A to play');
    expect(await queueIds()).toEqual([A.id]);

    // A player hiccup (YouTube error 5) must not stop the queue: one quiet retry of the same
    // video from where it was (not counted as another play), then — if it fails again — move on.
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
    await until(() => lastLoaded() === B.id, 'B after A failed twice');
    await until(() => ctx.player.status === 'playing' && ctx.player.current?.id === B.id, 'B to play');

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
    await key('f');
    expect(document.fullscreenElement).toBe(stage);
    await key('f');
    expect(document.fullscreenElement).toBe(null);

    // 5) A live stream only plays at normal speed: say so instead of showing a speed that won't happen.
    yt.state.rates = [1];
    await act(async () => { await ctx.player.playNow(LIVE); });
    await until(() => ctx.player.current?.id === LIVE.id && ctx.player.status === 'playing', 'the live video');
    await key('ArrowRight', { shiftKey: true });
    await until(() => document.querySelector('.cp-toast-title')?.textContent === 'This video only plays at normal speed', 'the normal-speed-only hint');
    delete yt.state.rates;

    await act(async () => { root.unmount(); });
    host.remove();
    delete document.fullscreenElement;
    delete HTMLElement.prototype.requestFullscreen;
    delete document.exitFullscreen;
  });
});

// ---------------------------------------------------------------------------------------------
// Reload: the last video carries on playing (not just cued), shown in the queue as Playing.
// If the browser blocks sound on a fresh page, it plays muted until the first key / click.
// ---------------------------------------------------------------------------------------------
describe('continue playing on reload', () => {
  it('starts the last video from where it was, and handles blocked sound', async () => {
    const { queueRepo } = await import('@/features/queue/queueRepo');
    const { historyRepo } = await import('@/features/history/historyRepo');
    const last = { ...VIDEO, id: 'resumevideo', title: 'Where I left off' };
    await db.open();
    await Promise.all([db.queue.clear(), db.history.clear(), db.settings.clear()]);
    await historyRepo.upsert(last); // played once before the reload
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
