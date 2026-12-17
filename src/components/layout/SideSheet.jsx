import { useEffect, useRef, useState } from 'react';
import { useUi } from '@/features/ui/UiProvider';
import { SHEET } from '@/config/app';
import { cn } from '@/lib/cn';

// How far a finger on a LIST must clearly go down before it pulls the sheet instead of scrolling
// (Android's touch slop, 8dp). A jitter of a pixel or two as the finger lands used to grab the sheet
// and lock the list for the whole swipe — the list "didn't feel the finger" until you let go.
// On the handle and the tabs there's nothing to scroll, so the sheet follows almost at once.
const LIST_SLOP = 8;
const BAR_SLOP = 2;
// Pulled down, then back up past where it started by this much: the list gets the finger back.
const GIVE_BACK = 12;

// Touches that belong to something else: typing, sliders, the queue's reorder handles (touch-none).
const NOT_A_SHEET_DRAG = 'input, textarea, select, [contenteditable="true"], .touch-none, [data-no-sheet-drag]';

/** The element that scrolls under `el` inside the sheet (or null): the drag waits for its top. */
function scrollerOf(el, sheet) {
  for (let n = el; n && n !== sheet; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight + 1) return n;
  }
  return null;
}

/**
 * Holds the side panel (queue, recent, search results, chapters, notes). From tablet up it's the
 * normal column / block — nothing here changes it. On phones (CSS, below SHEET.breakpoint) it's a
 * bottom sheet like YouTube's "Up next": opened from the bottom bar (Queue) or by anything that
 * shows the panel, closed by dragging it down, tapping outside, Esc or Back.
 *
 * Dragging (phones): a finger anywhere on the sheet pulls it down — on the handle and the tabs
 * at once, on a list once that list is scrolled to its top (otherwise the list scrolls, as usual).
 * The sheet follows the finger directly (style, no re-render per frame), so it stays smooth.
 */
export default function SideSheet({ hiddenOnDesktop, children }) {
  const { sheetOpen, setSheetOpen } = useUi();
  const sheetRef = useRef(null);
  const scrimRef = useRef(null);
  const moved = useRef(false);
  const openRef = useRef(sheetOpen);
  openRef.current = sheetOpen;

  const isPhone = () => window.innerWidth < SHEET.breakpoint;
  const close = () => setSheetOpen(false);
  // Live: a tablet's floating / split window can be made bigger or smaller at any time.
  const [phone, setPhone] = useState(isPhone);
  useEffect(() => {
    const onResize = () => setPhone(isPhone());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The window grew past phone size while the sheet was open: there's no sheet up there (the panel
  // sits beside the player), so close it — which also lets go of the page and the Back entry below.
  // Without this the page behind stayed locked (no scrolling) after making the window bigger.
  useEffect(() => {
    if (sheetOpen && !phone) setSheetOpen(false);
  }, [sheetOpen, phone, setSheetOpen]);

  // Phones: the Back gesture / button closes the sheet instead of leaving the app.
  useEffect(() => {
    if (!sheetOpen || !phone) return undefined;
    let popped = false;
    const onPop = () => { popped = true; setSheetOpen(false); };
    try { history.pushState({ calmplaySheet: true }, ''); } catch { return undefined; }
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (!popped && history.state?.calmplaySheet) { try { history.back(); } catch { /* ignore */ } }
    };
  }, [sheetOpen, phone, setSheetOpen]);

  // Phones: while the sheet is open the page behind it stays put — no scroll, no pull-to-refresh.
  // That's what lets the touch listeners below be passive: the browser never waits for us before
  // it scrolls a list, so a finger on the sheet never "sticks" for a moment.
  // (The page scrolls in an inner column, not <html>: every scrolling ancestor is held.)
  useEffect(() => {
    if (!sheetOpen || !phone) return undefined;
    const held = [document.documentElement];
    for (let n = sheetRef.current?.parentElement; n && n !== document.documentElement; n = n.parentElement) {
      const oy = getComputedStyle(n).overflowY;
      if (oy === 'auto' || oy === 'scroll') held.push(n);
    }
    const before = held.map((n) => [n.style.overflow, n.style.overscrollBehaviorY]);
    held.forEach((n) => { n.style.overflow = 'hidden'; n.style.overscrollBehaviorY = 'none'; });
    return () => held.forEach((n, i) => { [n.style.overflow, n.style.overscrollBehaviorY] = before[i]; });
  }, [sheetOpen, phone]);

  // ---- following the finger / mouse ----
  // At most one style write per frame (the newest position wins): smooth even when the phone is busy.
  const frame = useRef({ busy: false, dy: null });
  const paint = (dy) => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    sheet.dataset.dragging = 'true';
    sheet.style.willChange = 'transform';
    sheet.style.transform = `translateY(${dy}px)`;
    const scrim = scrimRef.current;
    if (scrim) {
      scrim.style.transition = 'none';
      scrim.style.opacity = String(Math.min(1, Math.max(0, 1 - dy / (sheet.offsetHeight || 1))));
    }
  };
  const follow = (dy) => {
    const f = frame.current;
    if (f.busy) { f.dy = dy; return; }
    paint(dy);
    f.busy = true;
    f.dy = null;
    requestAnimationFrame(() => {
      f.busy = false;
      if (f.dy != null && sheetRef.current?.dataset.dragging) paint(f.dy);
      f.dy = null;
    });
  };
  /**
   * Let go: close when pulled far or flicked, otherwise glide back — both from where the finger
   * left it, and a fast flick finishes faster (it keeps the finger's speed).
   */
  const release = (dy, speed) => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    frame.current.dy = null;
    const closing = dy > SHEET.closePx || speed > SHEET.closeSpeed;
    const left = closing ? Math.max(0, sheet.offsetHeight - dy) : dy;
    const ms = Math.round(Math.min(320, Math.max(140, left / Math.max(Math.abs(speed), 1.1))));
    const ease = 'cubic-bezier(.2,.8,.2,1)';
    // Closing: the transform first, "hidden" only when it's out of sight (as the stylesheet does).
    sheet.style.transition = closing ? `transform ${ms}ms ${ease}, visibility 0s linear ${ms}ms` : `transform ${ms}ms ${ease}`;
    delete sheet.dataset.dragging;
    sheet.style.transform = '';
    const scrim = scrimRef.current;
    if (scrim) { scrim.style.transition = `opacity ${ms}ms ease-out`; scrim.style.opacity = ''; }
    setTimeout(() => {
      sheet.style.transition = '';
      sheet.style.willChange = '';
      if (scrim) scrim.style.transition = '';
    }, ms + 40);
    if (closing) close();
  };

  // Touch: on the whole sheet, all passive (see above). A pull down on a list at its top scrolls
  // nothing (overscroll-behavior in index.css), so the sheet can simply follow it.
  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return undefined;
    let t = null;      // the touch that may become a drag
    let touch = null;  // every touch: where it started, and whether it moved (then it's no tap)
    let lastEnd = 0;

    const onStart = (e) => {
      t = null;
      const p0 = e.touches[0];
      touch = { x: p0.clientX, y: p0.clientY, moved: false };
      if (!openRef.current || !isPhone() || e.touches.length !== 1 || e.target.closest?.(NOT_A_SHEET_DRAG)) return;
      moved.current = false;
      const scroller = scrollerOf(e.target, sheet);
      t = { x: p0.clientX, y: p0.clientY, scroller, top: scroller ? scroller.scrollTop : 0, on: false, samples: [] };
    };
    const onMove = (e) => {
      const p = e.touches[0];
      if (touch && !touch.moved && Math.hypot(p.clientX - touch.x, p.clientY - touch.y) > 10) touch.moved = true;
      if (!t) return;
      const dy = p.clientY - t.y;
      const dx = p.clientX - t.x;
      if (!t.on) {
        // A list that's scrolling stays a scroll; only a clear pull down at its top moves the sheet.
        if (Math.abs(dx) > Math.abs(dy)) { if (Math.abs(dx) > 4) t = null; return; } // sideways
        if (dy < 0) { t = null; return; } // scrolling the list
        if (dy < (t.scroller ? LIST_SLOP : BAR_SLOP)) return; // not clearly a pull yet
        if (t.scroller && (t.top > 0 || t.scroller.scrollTop > 0)) { t = null; return; } // the list scrolls back up first
        t.on = true;
        moved.current = true;
        // The list can't scroll back under the finger while the sheet moves (finger going up again).
        if (t.scroller) { t.overflow = t.scroller.style.overflowY; t.scroller.style.overflowY = 'hidden'; }
        paint(dy); // at once, from where the finger first landed: the sheet is under it from the start
        return;
      }
      t.samples.push([p.clientY, e.timeStamp]);
      if (t.samples.length > 5) t.samples.shift();
      const y = p.clientY - t.y;
      // Changed its mind and went back up past the start: the sheet settles, the list takes over.
      if (t.scroller && y < -GIVE_BACK) {
        t.scroller.style.overflowY = t.overflow ?? '';
        t = null;
        release(0, 0);
        return;
      }
      follow(y >= 0 ? y : -Math.min(16, Math.sqrt(-y) * 2)); // above its spot: a little give, then firm
    };
    const onEnd = (e) => {
      lastEnd = performance.now();
      if (!t?.on) { t = null; return; }
      if (t.scroller) t.scroller.style.overflowY = t.overflow ?? '';
      const last = e.changedTouches[0];
      const dy = Math.max(0, last.clientY - t.y);
      const [y0, t0] = t.samples[0] ?? [last.clientY, e.timeStamp];
      const speed = (last.clientY - y0) / Math.max(1, e.timeStamp - t0); // px per ms, last moments
      t = null;
      if (e.type === 'touchcancel') release(0, 0); else release(dy, speed);
    };
    // A finger that moved (a scroll, a drag of the sheet) is never a tap: the browser can still
    // send a click at its end, and on a queue row that click started another video mid-way.
    const onClick = (e) => {
      if (touch?.moved && performance.now() - lastEnd < 800) {
        e.preventDefault();
        e.stopPropagation();
      }
      touch = null;
    };

    sheet.addEventListener('touchstart', onStart, { passive: true });
    sheet.addEventListener('touchmove', onMove, { passive: true });
    sheet.addEventListener('touchend', onEnd, { passive: true });
    sheet.addEventListener('touchcancel', onEnd, { passive: true });
    sheet.addEventListener('click', onClick, true);
    return () => {
      sheet.removeEventListener('touchstart', onStart);
      sheet.removeEventListener('touchmove', onMove);
      sheet.removeEventListener('touchend', onEnd);
      sheet.removeEventListener('touchcancel', onEnd);
      sheet.removeEventListener('click', onClick, true);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Mouse / pen: the handle only (a narrow desktop window). Touch is handled above.
  const drag = useRef(null);
  const onPointerDown = (e) => {
    if (e.pointerType === 'touch' || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { id: e.pointerId, y: e.clientY, t: performance.now() };
    moved.current = false;
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const y = Math.max(0, e.clientY - d.y);
    if (y > 4) moved.current = true;
    follow(y);
  };
  const onPointerUp = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const y = Math.max(0, e.clientY - d.y);
    const speed = y / Math.max(1, performance.now() - d.t);
    if (e.type === 'pointerup') release(y, speed); else release(0, 0);
  };

  return (
    <>
      <div ref={scrimRef} className="sheet-scrim" data-open={sheetOpen || undefined} onClick={close} aria-hidden="true" />
      <div
        ref={sheetRef}
        className={cn('side-sheet flex shrink-0 lg:min-h-0 lg:shrink', hiddenOnDesktop && 'lg:hidden')}
        data-open={sheetOpen || undefined}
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
