import { useEffect, useRef } from 'react';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useUi } from '@/features/ui/UiProvider';
import { shuffleQueue } from '@/features/queue/useQueue';
import { settingsRepo } from '@/features/settings/settingsRepo';
import { notify } from '@/lib/notify';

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
  ['P', 'Previous video'],
  ['R', 'Repeat this video'],
  ['S', 'Shuffle queue'],
  ['A', 'Autoplay next on / off'],
  ['C', 'Copy link'],
  ['T', 'Focus mode'],
  ['/', 'Search'],
  ['L', 'Paste a link'],
  ['H', 'History'],
  [',', 'Settings'],
  [']', 'Show / hide panel'],
  ['Esc', 'Leave full screen / focus mode, or back to the player'],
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

const isSpace = (e) => e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar';

/** Flip a boolean setting, reading the stored value at key-press time. */
async function toggleSetting(key, onText, offText) {
  const on = !(await settingsRepo.get(key));
  await settingsRepo.set(key, on);
  notify.info(on ? onText : offText, { id: key });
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

    // ---- Player keys (Space, arrows) work wherever the focus is on the page — not while typing.
    // They run first (capture) and swallow the key: Space never "clicks" a focused button, and the
    // arrows never scroll the page. Only a queue row that is being moved WITH THE KEYBOARD right
    // now (picked up with Enter; aria-pressed while dragging) keeps the arrows / Space for itself —
    // a drag handle that merely kept focus after a mouse drag no longer blocks the player keys.
    const spaceTarget = (e) => !(
      e.ctrlKey || e.metaKey || e.altKey || typingIn(e.target) || dialogOpen()
      || e.target?.closest?.('[aria-roledescription="sortable"][aria-pressed="true"]')
    );
    const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
    function onSpaceDown(e) {
      const space = isSpace(e);
      if ((!space && !ARROWS.has(e.key)) || !spaceTarget(e)) return;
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
      if (!isSpace(e) || !spaceTarget(e)) return;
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
        if (u.focusMode) u.setFocusMode(false);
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
        n: () => p.playNext(),
        p: () => p.playPrevious(),
        r: () => toggleSetting('repeatOne', 'Repeating this video', 'Repeat off'),
        s: () => shuffleQueue(),
        a: () => toggleSetting('autoplayNext', 'Autoplay on', 'Autoplay off'),
        c: () => p.copyLink(),
        t: () => u.toggleFocus(),
        h: () => u.openHistory(),
        ',': () => u.openSettings(),
        ']': () => u.toggleRight(),
        '?': () => u.setShortcutsOpen(true),
      };
      const run = actions[key];
      if (!run) return;
      e.preventDefault();
      run();
    }

    window.addEventListener('keydown', onSpaceDown, true);
    window.addEventListener('keyup', onSpaceUp, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onSpaceDown, true);
      window.removeEventListener('keyup', onSpaceUp, true);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
}
