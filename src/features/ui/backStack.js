/*
  Back — the phone's button or gesture, the browser's arrow — goes to the screen you came from, and
  leaves Calmplay only from Home. (The app is one page, so without this Back left it from anywhere.)

  The screens you went through are kept as a short stack, and the browser's history follows it, one
  entry per screen:  home → library → playlist:abc → (sheet)
    · going to a screen that's already in the stack goes BACK to it instead of adding it again, so
      Home is always the way out and Back never walks in circles;
    · the queue sheet and cinema mode are layers on top of a screen: Back closes them first.
*/
const KEY = 'calmplay';
const LAYERS = new Set(['sheet', 'cinema']);
const TRAVEL_MS = 600; // history.go() answers with "popstate"; carry on without it after this long

/**
 * @param {{ onBack: (to: { page: string, layer: string | null }) => void, win?: Window }} opts
 *   onBack: Back (or Forward) was pressed — show that screen.
 */
export function createBackStack({ onBack, win = window }) {
  // Entries from before a reload are still in the browser's history, but the app starts at Home again.
  const visit = `${Date.now()}-${Math.random()}`;
  let stack = ['home'];
  let wanted = null;    // [page, layer] to show, not yet in the history
  let travelling = 0;   // a history.go() of ours is under way

  const write = (method) => {
    const other = method === 'replaceState' ? win.history.state : null;
    try { win.history[method]({ ...other, [KEY]: { visit, stack } }, ''); } catch { /* no history here */ }
  };
  const pagesOf = (s) => s.filter((x) => !LAYERS.has(x));
  const arrived = () => {
    clearTimeout(travelling);
    travelling = 0;
    settle();
  };

  /** The stack that shows `page` (with `layer` on top). */
  function target([page, layer]) {
    const pages = pagesOf(stack);
    const at = pages.lastIndexOf(page);
    let next;
    if (at >= 0) next = pages.slice(0, at + 1);
    // Out of a playlist that wasn't opened from the Library ("All playlists", or it was deleted):
    // the Library takes its place — Back must not lead into it again.
    else if (page === 'library' && pages.at(-1)?.startsWith('playlist:')) next = [...pages.slice(0, -1), page];
    else next = [...pages, page];
    return layer ? [...next, layer] : next;
  }

  function settle() {
    if (travelling || !wanted) return;
    const next = target(wanted);
    let same = 0;
    while (same < stack.length && same < next.length && stack[same] === next[same]) same += 1;
    const drop = stack.length - same;
    const add = next.slice(same);
    // Entries to drop: step back over them. The last one is reused when something takes its place.
    const steps = add.length ? drop - 1 : drop;
    if (steps > 0) {
      stack = stack.slice(0, stack.length - steps);
      travelling = setTimeout(arrived, TRAVEL_MS);
      win.history.go(-steps);
      return; // the rest once we're there
    }
    wanted = null;
    if (drop) { stack = [...stack.slice(0, same), add.shift()]; write('replaceState'); }
    for (const screen of add) { stack = [...stack, screen]; write('pushState'); }
  }

  function onPop(e) {
    if (travelling) { arrived(); return; }
    const entry = e.state?.[KEY];
    if (entry?.visit !== visit) {
      // From before a reload: there's no screen of ours to go back to. Already at Home → step on out.
      const wasHome = stack.length === 1;
      stack = ['home'];
      write('replaceState');
      if (wasHome) win.history.back(); else onBack({ page: 'home', layer: null });
      return;
    }
    stack = entry.stack;
    const layer = LAYERS.has(stack.at(-1)) ? stack.at(-1) : null;
    onBack({ page: pagesOf(stack).at(-1), layer });
  }

  write('replaceState');
  win.addEventListener('popstate', onPop);
  return {
    /** The app shows this now. */
    show(page, layer = null) { wanted = [page, layer]; settle(); },
    /** Is this screen one we came through (so going there is going back)? */
    has: (page) => stack.includes(page),
    destroy() { clearTimeout(travelling); win.removeEventListener('popstate', onPop); },
  };
}
