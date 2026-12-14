import { useEffect, useRef, useState } from 'react';
import { isPhoneNow } from '@/lib/useMedia';

const EXIT_MS = 200;
const motionReduced = () => document.documentElement.dataset.motion === 'reduce'
  || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Native <dialog> modal: focus is trapped by the browser, Esc closes, focus returns to the trigger.
 *
 * Phones (CSS, .cp-dialog in index.css): a Material bottom sheet — it rises from the bottom edge
 * (enter easing), has a drag handle, and leaves downward (exit easing, quicker). Pull the handle or
 * the title down to close it; Esc, Back and a tap on the dim area close it too, all with the
 * same slide. Elsewhere: the centred dialog as before.
 */
export default function Dialog({ open, onClose, title, children, footer, labelledBy = 'dialog-title' }) {
  const ref = useRef(null);
  const closing = useRef(false);
  const [leaving, setLeaving] = useState(false); // phones: keep the content while it slides away

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { closing.current = false; d.style.transform = ''; d.showModal(); }
    if (!open && d.open) slideOut(d, () => d.close());
  }, [open]);

  /** Phones: slide down from where it is, then really close. Elsewhere: close at once. */
  function slideOut(d, done) {
    if (closing.current) return;
    if (!isPhoneNow() || typeof d.animate !== 'function' || motionReduced()) { done(); return; }
    closing.current = true;
    setLeaving(true);
    const from = d.style.transform || 'translateY(0)';
    d.style.transform = '';
    const a = d.animate([{ transform: from }, { transform: 'translateY(100%)' }], { duration: EXIT_MS, easing: 'cubic-bezier(.3, 0, .8, .15)', fill: 'forwards' });
    d.classList.add('cp-dialog-leaving');
    a.onfinish = () => { done(); a.cancel(); d.classList.remove('cp-dialog-leaving'); closing.current = false; setLeaving(false); };
  }

  // Esc / Back: let the sheet slide away instead of vanishing (the parent then sets open=false).
  const onCancel = (e) => {
    if (!isPhoneNow()) return; // desktop: the browser closes it, onClose follows
    e.preventDefault();
    onClose();
  };

  // ---- phones: pull the handle (or the title) down to close ----
  const drag = useRef(null);
  const onDown = (e) => {
    if (!isPhoneNow() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { id: e.pointerId, y: e.clientY, t: performance.now(), samples: [] };
  };
  const onMove = (e) => {
    const g = drag.current;
    const d = ref.current;
    if (!g || g.id !== e.pointerId || !d) return;
    const y = e.clientY - g.y;
    g.samples.push([y, performance.now()]);
    if (g.samples.length > 5) g.samples.shift();
    d.style.transition = 'none';
    d.style.transform = `translateY(${y > 0 ? y : -Math.min(12, Math.sqrt(-y) * 2)}px)`;
  };
  const onUp = (e) => {
    const g = drag.current;
    const d = ref.current;
    if (!g || g.id !== e.pointerId || !d) return;
    drag.current = null;
    const y = e.clientY - g.y;
    const [y0, t0] = g.samples[0] ?? [y, performance.now()];
    const speed = (y - y0) / Math.max(1, performance.now() - t0);
    if (e.type === 'pointerup' && (y > 100 || (y > 16 && speed > 0.6))) { onClose(); return; }
    d.style.transition = 'transform 200ms cubic-bezier(.2, 0, 0, 1)';
    d.style.transform = '';
  };
  const grab = { onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp };

  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      onClose={onClose}
      onCancel={onCancel}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className="cp-dialog m-auto w-[min(440px,calc(100vw-32px))] rounded-2xl border border-line-strong bg-surface-raised p-0 text-ink shadow-float backdrop:bg-black/50"
    >
      {open || leaving ? (
        <div className="cp-dialog-body flex flex-col gap-4 p-5">
          <div className="cp-dialog-grab" aria-hidden="true" {...grab}><span /></div>
          <h2 id={labelledBy} className="cp-dialog-title m-0 text-base font-bold" {...grab}>{title}</h2>
          <div className="text-sm text-ink-2">{children}</div>
          {footer ? <div className="cp-dialog-footer flex justify-end gap-2">{footer}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
}
