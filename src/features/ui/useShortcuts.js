import { useEffect, useRef } from 'react';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useUi } from '@/features/ui/UiProvider';
import { shuffleQueue } from '@/features/queue/useQueue';
import { settingsRepo } from '@/features/settings/settingsRepo';
import { SHEET } from '@/config/app';
import { flashOsd } from '@/features/player/osd';

/** Shown in the "?" dialog — keep in step with the handlers below. */
export const SHORTCUTS = [
  ['Space', 'Play / pause'],
  ['K', 'Play / pause'],
  ['↑ / ↓', 'Volume up / down'],
  ['M', 'Sound off / on'],
  ['← / →', '5 seconds back / forward'],
  ['0 – 9', 'Jump to 0% – 90% of the video'],
  ['Shift + → / ↑', 'Faster'],
  ['Shift + ← / ↓', 'Slower'],
  ['F', 'Full screen'],
  ['N', 'Next video'],
  ['Shift + N', 'Notes on this video'],
  ['P', 'Previous video'],
  ['R', 'Repeat this video'],
  ['S', 'Shuffle queue'],
  ['A', 'Autoplay next on / off'],
  ['C', 'Captions on / off'],
  ['Shift + C', 'Copy link'],
  ['T', 'Cinema mode (from full screen too)'],
  ['I', 'Mini player + Home (I again: big player)'],
  ['O', 'Chapters on / off'],
  ['Shift + S', 'Save to playlist'],
  ['/', 'Search'],
  ['L', 'Paste a link'],
  ['Ctrl + V', 'Add a copied link (outside a text box)'],
  ['H', 'Library (history, playlists & notes)'],
  ['G', 'Stats'],
  [',', 'Settings'],
  [']', 'Show / hide panel'],
  ['Esc', 'Leave full screen / cinema mode, or back to the player'],
  ['?', 'This list'],
];

/** Typing somewhere: keys must type, never control the player. */
function typingIn(el) {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) return true;
  if (tag !== 'INPUT') return false;
  return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'color', 'file'].includes((el.type || 'text').toLowerCase());
}

/**
 * Full screen shows only the player. Keys that open something else (cinema mode, a page, a panel,
 * a text box) set it up first and then leave full screen, so you land straight in it — no flash of
 * the old layout in between.
 */
const leaveFullscreen = () => { if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); };
const LEAVES_FULLSCREEN = new Set(['/', 'l', 'i', 'o', 'h', 'g', ',', ']', 't']);

const isSpace = (e) => e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar';

/** Controls that use the arrow keys themselves (theme / option pickers, tabs, sliders). */
const ARROW_OWNERS = '[role="radiogroup"], [role="radio"], [role="tablist"], [role="tab"], [role="slider"], input[type="range"], input[type="radio"], select';
/** Open pop-up menus: Space and arrows always work inside them. */
const OPEN_MENUS = '[role="menu"], [role="listbox"]';

/** Controls Space "presses" (a button, a switch, a checkbox…). */
const SPACE_OWNERS = 'button, [role="button"], [role="switch"], [role="checkbox"], [role="radio"], [role="tab"], [role^="menuitem"], [role="option"], input, summary, a[href]';


/** Flip a boolean player setting, reading the stored value at key-press time (pill on the video). */
async function toggleSetting(key, onText, offText) {
  const on = !(await settingsRepo.get(key));
  await settingsRepo.set(key, on);
  flashOsd(on ? onText : offText);
}

/**
 * One global keyboard handler for the app (while this tab is the active one).
 * Ignored while typing, with Ctrl/Cmd/Alt, or while a dialog is open. Settings and the queue are
 * read when a key is pressed rather than subscribed to, so the app shell doesn't re-render on
 * every change. Note: when the YouTube player itself has focus (you clicked inside the video),
 * keys go to YouTube, which handles Space, F, 0–9 and Shift + > / < the same way.
 */
export function useShortcuts() {
  const player = usePlayer();
  const ui = useUi();
  const ref = useRef();
  ref.current = { player, ui };

  useEffect(() => {
    const dialogOpen = () => !!document.querySelector('dialog[open]');

    // How the focus got where it is: with Tab (keyboard) or by a click / tap (pointer). Only a
    // control reached with Tab gets Space and the arrows for itself — after a CLICK on a button,
    // Space still plays / pauses the video.
    let modality = 'pointer';
    const onPointerInput = () => { modality = 'pointer'; };
    const onTabKey = (e) => { if (e.key === 'Tab') modality = 'keyboard'; };
    const keyboardFocused = () => modality === 'keyboard';

    // ---- Player keys (Space, arrows) work wherever the focus is on the page — not while typing.
    // They run first (capture) and swallow the key: Space doesn't "click" a button you clicked
    // before, and the arrows don't scroll the player view. Exceptions, where the key belongs to
    // the page instead:
    //   · a queue row being moved WITH THE KEYBOARD right now (picked up with Enter);
    //   · Space on a control reached with Tab (press a button / switch from the keyboard);
    //   · arrows in a control that uses them (theme picker, tabs, menus…);
    //   · ↑ / ↓ on Home and the Library, Stats and Settings pages: they scroll the page (unless the focus is
    //     on the mini player).
    const playerKeysAllowed = (e) => !(
      e.ctrlKey || e.metaKey || e.altKey || typingIn(e.target) || dialogOpen()
      || e.target?.closest?.('[aria-roledescription="sortable"][aria-pressed="true"]')
    );
    const keyBelongsToPage = (e, space) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t || t.closest('[data-player-slot]')) return false;
      if (t.closest(OPEN_MENUS)) return true; // an open menu keeps both while it's open
      if (space) return keyboardFocused(t) && !!t.closest(SPACE_OWNERS);
      // After a mouse click on a tab / theme card the arrows still seek; after Tab they move.
      if (keyboardFocused(t) && t.closest(ARROW_OWNERS)) return true;
      const pageOpen = ref.current.ui.mainView !== 'player';
      return pageOpen && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown');
    };
    const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
    function onSpaceDown(e) {
      const space = isSpace(e);
      if ((!space && !ARROWS.has(e.key)) || !playerKeysAllowed(e) || keyBelongsToPage(e, space)) return;
      e.preventDefault();
      e.stopPropagation();
      const p = ref.current.player;
      if (space) { if (!e.repeat) p.togglePlay(); return; }
      if (e.shiftKey) { p.changeSpeed(e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : -1); return; }
      if (e.key === 'ArrowUp') p.changeVolume(5);
      else if (e.key === 'ArrowDown') p.changeVolume(-5);
      else p.seekBy(e.key === 'ArrowRight' ? 5 : -5);
    }
    function onSpaceUp(e) {
      // Buttons "click" on Space key-up: block that too, the key-down already did the work.
      if (!isSpace(e) || !playerKeysAllowed(e) || keyBelongsToPage(e, true)) return;
      e.preventDefault();
      e.stopPropagation();
    }

    function onKey(e) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const { player: p, ui: u } = ref.current;
      if (e.key === 'Escape') {
        if (dialogOpen() || document.fullscreenElement) return; // the dialog / browser handles it
        // Esc in a text box: leave the box, so the shortcuts work again.
        if (typingIn(document.activeElement)) { document.activeElement.blur(); return; }
        if (u.sheetOpen && window.innerWidth < SHEET.breakpoint) u.setSheetOpen(false); // phones: the bottom sheet first
        else if (u.focusMode) u.setCinema(false);
        else if (u.mainView !== 'player') u.closePage();
        return;
      }
      if (typingIn(document.activeElement) || dialogOpen()) return;

      // YouTube's Shift + > / < also change the speed (Shift + arrows are handled above).
      if (e.key === '>' || e.key === '<') {
        e.preventDefault();
        p.changeSpeed(e.key === '>' ? 1 : -1);
        return;
      }
      // 0–9: jump to that tenth of the video (top row and number pad; not with Shift).
      if (!e.shiftKey && /^[0-9]$/.test(e.key)) {
        e.preventDefault();
        p.seekToFraction(Number(e.key) / 10);
        return;
      }

      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const actions = {
        '/': () => document.getElementById('search-input')?.focus(),
        l: () => document.getElementById('link-input')?.focus(),
        k: () => p.togglePlay(),
        f: () => p.toggleFullscreen(),
        m: () => p.toggleMute(),
        n: () => (e.shiftKey ? u.toggleNotes() : p.playNext()),
        p: () => p.playPrevious(),
        r: () => toggleSetting('repeatOne', 'Repeat on', 'Repeat off'),
        s: () => (e.shiftKey ? (p.current ? u.openSave([p.current]) : null) : shuffleQueue()),
        a: () => toggleSetting('autoplayNext', 'Autoplay on', 'Autoplay off'),
        c: () => (e.shiftKey ? p.copyLink() : p.toggleCaptions()),
        // From full screen, T always lands in cinema mode (leaving full screen on the way).
        t: () => u.setCinema(document.fullscreenElement ? true : !u.focusMode),
        i: () => u.toggleBrowse(),
        o: () => u.toggleChapters(),
        h: () => u.openLibrary(),
        g: () => u.openStats(),
        ',': () => u.openSettings(),
        ']': () => u.toggleRight(),
        '?': () => u.setShortcutsOpen(true),
      };
      const run = actions[key];
      if (!run) return;
      e.preventDefault();
      run();
      if (LEAVES_FULLSCREEN.has(key) || (key === 'n' && e.shiftKey)) leaveFullscreen();
    }

    window.addEventListener('pointerdown', onPointerInput, true);
    window.addEventListener('keydown', onTabKey, true);
    window.addEventListener('keydown', onSpaceDown, true);
    window.addEventListener('keyup', onSpaceUp, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointerInput, true);
      window.removeEventListener('keydown', onTabKey, true);
      window.removeEventListener('keydown', onSpaceDown, true);
      window.removeEventListener('keyup', onSpaceUp, true);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
}
