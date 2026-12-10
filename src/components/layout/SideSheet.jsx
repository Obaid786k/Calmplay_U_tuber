import { useEffect, useRef, useState } from 'react';
import { useUi } from '@/features/ui/UiProvider';
import { SHEET } from '@/config/app';
import { cn } from '@/lib/cn';

/**
 * Holds the side panel (queue, recent, search results, chapters, notes). From tablet up it's the
 * normal column / block — nothing here changes it. On phones (CSS, below SHEET.breakpoint) it's a
 * bottom sheet like YouTube's "Up next": opened from the bottom bar (Queue) or by anything that
 * shows the panel, closed by dragging the handle down, tapping outside, Esc or Back.
 */
export default function SideSheet({ hiddenOnDesktop, children }) {
  const { sheetOpen, setSheetOpen } = useUi();
  const [dy, setDy] = useState(0);
  const drag = useRef(null);
  const moved = useRef(false);

  const isPhone = () => window.innerWidth < SHEET.breakpoint;
  const close = () => setSheetOpen(false);

  // Phones: the Back gesture / button closes the sheet instead of leaving the app.
  useEffect(() => {
    if (!sheetOpen || !isPhone()) return undefined;
    let popped = false;
    const onPop = () => { popped = true; setSheetOpen(false); };
    try { history.pushState({ calmplaySheet: true }, ''); } catch { return undefined; }
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (!popped && history.state?.calmplaySheet) { try { history.back(); } catch { /* ignore */ } }
    };
  }, [sheetOpen, setSheetOpen]);

  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { id: e.pointerId, y: e.clientY, t: performance.now() };
    moved.current = false;
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const y = Math.max(0, e.clientY - d.y);
    if (y > 4) moved.current = true;
    setDy(y);
  };
  const onPointerUp = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const y = Math.max(0, e.clientY - d.y);
    const speed = y / Math.max(1, performance.now() - d.t);
    setDy(0);
    if (e.type === 'pointerup' && (y > SHEET.closePx || speed > SHEET.closeSpeed)) close();
  };

  return (
    <>
      <div className="sheet-scrim" data-open={sheetOpen || undefined} onClick={close} aria-hidden="true" />
      <div
        className={cn('side-sheet flex shrink-0 lg:min-h-0 lg:shrink', hiddenOnDesktop && 'lg:hidden')}
        data-open={sheetOpen || undefined}
        data-dragging={dy ? 'true' : undefined}
        style={dy ? { transform: `translateY(${dy}px)` } : undefined}
      >
        <button
          type="button"
          className="sheet-grab"
          aria-label="Close panel"
          title="Drag down or tap to close"
          onClick={() => { if (!moved.current) close(); moved.current = false; }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <span />
        </button>
        {children}
      </div>
    </>
  );
}
