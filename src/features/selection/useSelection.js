import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/**
 * Multi-select for a list (queue, history, a playlist). "Select" turns it on; then a click on a
 * row ticks it, Shift + click ticks the whole range from the last one, Ctrl/Cmd + A ticks all,
 * Esc (or Done) leaves. Rows that disappear (removed, cleared) drop out of the selection.
 * @param {Array<string|number>} ids the rows on screen, in order
 */
export function useSelection(ids) {
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const anchor = useRef(null);
  const idsRef = useRef(ids);
  idsRef.current = ids;

  const key = ids.join('|');
  useEffect(() => {
    const have = new Set(idsRef.current);
    setSelected((prev) => {
      const keep = new Set([...prev].filter((id) => have.has(id)));
      return keep.size === prev.size ? prev : keep;
    });
  }, [key]);

  const start = useCallback((firstId) => {
    setSelecting(true);
    if (firstId != null) { setSelected(new Set([firstId])); anchor.current = firstId; }
  }, []);
  const stop = useCallback(() => { setSelecting(false); setSelected(new Set()); anchor.current = null; }, []);
  const clear = useCallback(() => setSelected(new Set()), []);
  const selectAll = useCallback(() => setSelected(new Set(idsRef.current)), []);

  const toggle = useCallback((id, { range = false } = {}) => {
    setSelected((prev) => {
      const next = new Set(prev);
      const list = idsRef.current;
      if (range && anchor.current != null && list.includes(anchor.current)) {
        const [a, b] = [list.indexOf(anchor.current), list.indexOf(id)].sort((x, y) => x - y);
        for (let i = a; i <= b; i += 1) next.add(list[i]);
      } else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    anchor.current = id;
  }, []);

  // Esc leaves selection (before Esc's usual "back to the player"); Ctrl/Cmd + A selects all.
  useEffect(() => {
    if (!selecting) return undefined;
    const onKey = (e) => {
      if (document.querySelector('dialog[open]')) return;
      const t = e.target;
      const typing = t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      if (e.key === 'Escape' && !typing) {
        e.preventDefault();
        e.stopImmediatePropagation();
        stop();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !typing) {
        e.preventDefault();
        selectAll();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [selecting, stop, selectAll]);

  return useMemo(() => ({
    selecting,
    selected,
    count: selected.size,
    allSelected: ids.length > 0 && selected.size === ids.length,
    isSelected: (id) => selected.has(id),
    toggle, start, stop, clear, selectAll,
  }), [selecting, selected, ids.length, toggle, start, stop, clear, selectAll]);
}

/** Row props for selection mode: a click (or Shift + click) ticks the row instead of playing it. */
export function rowSelection(sel, id) {
  if (!sel.selecting) return null;
  return {
    checked: sel.isSelected(id),
    toggle: (e) => sel.toggle(id, { range: !!e?.shiftKey }),
  };
}
