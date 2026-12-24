import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createBackStack } from '@/features/ui/backStack';

/** A browser history that answers like the real one: go() moves later and says so with "popstate". */
function fakeWindow() {
  const entries = [{ state: null }];
  let at = 0;
  let onPop = null;
  const win = {
    left: false, // Back was pressed on the first entry: out of the app
    addEventListener: (_, fn) => { onPop = fn; },
    removeEventListener: () => { onPop = null; },
    history: {
      get state() { return entries[at].state; },
      pushState(state) { entries.splice(at + 1); entries.push({ state }); at += 1; },
      replaceState(state) { entries[at] = { state }; },
      go(n) { setTimeout(() => { if (at + n < 0) { win.left = true; return; } at += n; onPop?.({ state: entries[at].state }); }, 5); },
      back() { win.history.go(-1); },
    },
    get length() { return entries.length; },
    get at() { return at; },
  };
  return win;
}

describe('Back: the screen you came from', () => {
  let win;
  let shown;
  let stack;
  const settle = () => vi.advanceTimersByTime(50);
  /** The app shows a screen (as UiProvider does). */
  const go = (page, layer) => { shown = layer ? `${page}+${layer}` : page; stack.show(page, layer ?? null); settle(); };
  const back = () => { win.history.back(); settle(); };
  beforeEach(() => {
    vi.useFakeTimers();
    win = fakeWindow();
    shown = 'home';
    stack = createBackStack({ win, onBack: ({ page, layer }) => { shown = layer ? `${page}+${layer}` : page; stack.show(page, layer); } });
  });
  afterEach(() => { stack.destroy(); vi.useRealTimers(); });

  it('goes back one screen at a time, and leaves the app only from Home', () => {
    go('library'); go('playlist:7'); go('settings');
    back(); expect(shown).toBe('playlist:7');
    back(); expect(shown).toBe('library');
    back(); expect(shown).toBe('home');
    expect(win.left).toBe(false);
    back(); expect(win.left).toBe(true);
  });

  it('closes the queue sheet and cinema mode first', () => {
    go('player'); go('player', 'sheet');
    back(); expect(shown).toBe('player');
    go('player', 'cinema');
    back(); expect(shown).toBe('player');
    back(); expect(shown).toBe('home');
  });

  it('never walks in circles: a screen you came through is gone back to, not added again', () => {
    go('library'); go('settings'); go('library'); go('settings'); go('home');
    expect(win.at).toBe(0);
    go('player');
    back(); expect(shown).toBe('home');
    back(); expect(win.left).toBe(true);
  });

  it('closing the sheet by hand takes its step out of the history too', () => {
    go('player'); go('player', 'sheet'); go('player');
    back(); expect(shown).toBe('home');
  });

  it('knows which screens you came through', () => {
    go('library'); go('settings');
    expect(['home', 'library', 'stats'].map(stack.has)).toEqual([true, true, false]);
  });
});
