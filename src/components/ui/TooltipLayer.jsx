import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const SHOW_DELAY = 320;   // hover this long before the tip appears…
const SWITCH_WINDOW = 400; // …unless another tip just closed: then moving along a toolbar is instant
const GAP = 8;            // between the element and the tip
const EDGE = 8;           // keep the tip this far inside the window

const INTERACTIVE = 'button, a[href], input, select, textarea, summary, [role="button"], [role="tab"], [role="switch"], [role="radio"]';

/** Controls always get their tip; plain text only when it's clipped (ellipsis / line clamp). */
function worthShowing(el) {
  if (el.matches(INTERACTIVE)) return true;
  return el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
}

/** "Next  N" → { label: 'Next', key: 'N' } — two or more spaces separate the shortcut key. */
export function splitTip(text) {
  const parts = String(text).split(/\s{2,}/);
  const last = parts[parts.length - 1];
  if (parts.length > 1 && last.length <= 5) return { label: parts.slice(0, -1).join(' '), key: last };
  return { label: String(text), key: null };
}

/**
 * One modern tooltip for the whole app. It reads the existing `title` attributes, so no component
 * needs changing: while an element is hovered (or focused with the keyboard) its title is moved
 * to data-cp-tip — which stops the browser's plain tooltip — and shown as a styled, eased chip;
 * the title is put back when the pointer leaves. Touch never shows tips; elements inside a
 * <dialog> keep the native tooltip (the dialog sits above everything else). Nothing shows over
 * the video player ([data-no-tip], iframes) or for plain text that fits.
 */
export default function TooltipLayer() {
  const [tip, setTip] = useState(null);     // { label, key, rect }
  const [place, setPlace] = useState(null); // { left, top, below }
  const tipRef = useRef(null);
  const s = useRef({ el: null, timer: 0, lastHide: 0 }).current;

  useEffect(() => {
    const restore = (el) => {
      if (!el || el.dataset.cpTip == null) return;
      if (!el.hasAttribute('title')) el.setAttribute('title', el.dataset.cpTip);
      delete el.dataset.cpTip;
    };
    const hide = () => {
      clearTimeout(s.timer);
      if (s.el) { restore(s.el); s.el = null; s.lastHide = Date.now(); }
      setTip(null);
    };
    const enter = (el, delay) => {
      if (el === s.el) return;
      hide();
      const text = el.getAttribute('title');
      if (!text) return;
      s.el = el;
      el.dataset.cpTip = text;
      el.removeAttribute('title'); // also stops the browser's own label
      // No label at all over the video (the YouTube iframe carries a title), and none for plain
      // text that isn't cut off — it would only repeat what's already on screen.
      if (el.tagName === 'IFRAME' || el.closest('[data-no-tip]') || !worthShowing(el)) return;
      const quick = Date.now() - s.lastHide < SWITCH_WINDOW;
      s.timer = setTimeout(() => {
        if (s.el !== el || !el.isConnected) return;
        setTip({ ...splitTip(text), rect: el.getBoundingClientRect() });
      }, quick ? 0 : delay);
    };
    const tipTarget = (node) => {
      const el = node?.closest?.('[title], [data-cp-tip]');
      return el && !el.closest('dialog') ? el : null;
    };

    const onOver = (e) => {
      if (e.pointerType === 'touch') return;
      const el = tipTarget(e.target);
      if (el && el.hasAttribute('title')) enter(el, SHOW_DELAY);
    };
    const onOut = (e) => {
      if (!s.el) return;
      if (e.relatedTarget && s.el.contains(e.relatedTarget)) return; // moving within the element
      hide();
    };
    const onFocusIn = (e) => {
      const el = tipTarget(e.target);
      let keyboard = false;
      try { keyboard = !!el?.matches(':focus-visible'); } catch { /* old engines */ }
      if (el && keyboard && el.hasAttribute('title')) enter(el, 0);
    };

    const opts = { capture: true, passive: true };
    document.addEventListener('pointerover', onOver, opts);
    document.addEventListener('pointerout', onOut, opts);
    document.addEventListener('focusin', onFocusIn, opts);
    document.addEventListener('focusout', hide, opts);
    document.addEventListener('pointerdown', hide, opts);
    document.addEventListener('keydown', hide, opts);
    document.addEventListener('scroll', hide, opts);
    window.addEventListener('resize', hide);
    window.addEventListener('blur', hide);
    return () => {
      hide();
      document.removeEventListener('pointerover', onOver, opts);
      document.removeEventListener('pointerout', onOut, opts);
      document.removeEventListener('focusin', onFocusIn, opts);
      document.removeEventListener('focusout', hide, opts);
      document.removeEventListener('pointerdown', hide, opts);
      document.removeEventListener('keydown', hide, opts);
      document.removeEventListener('scroll', hide, opts);
      window.removeEventListener('resize', hide);
      window.removeEventListener('blur', hide);
    };
  }, [s]);

  // Measure the tip, then place it above the element (or below if there's no room), centred and
  // kept inside the window.
  useLayoutEffect(() => {
    if (!tip || !tipRef.current) { setPlace(null); return; }
    const { width: w, height: h } = tipRef.current.getBoundingClientRect();
    const r = tip.rect;
    const below = r.top - h - GAP < EDGE;
    const top = below ? r.bottom + GAP : r.top - h - GAP;
    const left = Math.min(Math.max(EDGE, r.left + r.width / 2 - w / 2), window.innerWidth - w - EDGE);
    setPlace({ left, top, below });
  }, [tip]);

  if (!tip) return null;
  return (
    <div
      ref={tipRef}
      role="tooltip"
      className="cp-tip"
      data-show={place ? 'true' : 'false'}
      style={{
        left: place?.left ?? 0,
        top: place?.top ?? 0,
        visibility: place ? 'visible' : 'hidden',
        '--tip-shift': place?.below ? '-4px' : '4px',
        '--tip-origin': place?.below ? '50% 0%' : '50% 100%',
      }}
    >
      <span>{tip.label}</span>
      {tip.key ? <kbd>{tip.key}</kbd> : null}
    </div>
  );
}
