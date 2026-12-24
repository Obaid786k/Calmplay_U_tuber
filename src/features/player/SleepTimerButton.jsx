import { useEffect, useRef, useState } from 'react';
import { usePlayer } from '@/features/player/PlayerProvider';
import { SLEEP_CHOICES, sleepLabel } from '@/features/player/sleepTimer';
import { SleepIcon } from '@/components/icons';

/** A clock that ticks every `ms` while `on` (for the "23m" left on the button). */
function useNow(on, ms = 15_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [on, ms]);
  return now;
}

/**
 * Sleep timer: pause after 15 / 30 / 45 / 60 minutes, or when this video ends.
 * A toggle-style button (grey off / solid on, with the time left) that opens a small menu.
 */
export default function SleepTimerButton({ size = 38 }) {
  const { sleep, setSleepTimer } = usePlayer();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const now = useNow(!!sleep?.endsAt);
  const left = sleepLabel(sleep, now);
  const current = sleep ? (sleep.atEnd ? 'end' : sleep.minutes) : null;

  // Close on a click elsewhere; put the keyboard on the chosen (or first) item when it opens.
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!wrapRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', onDown, true);
    const items = [...(menuRef.current?.querySelectorAll('[role^="menuitem"]') ?? [])];
    (items.find((i) => i.getAttribute('aria-checked') === 'true') ?? items[0])?.focus({ preventScroll: true });
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [open]);

  const choose = (value) => {
    setSleepTimer(value);
    setOpen(false);
    buttonRef.current?.focus({ preventScroll: true });
  };

  const onMenuKey = (e) => {
    const items = [...menuRef.current.querySelectorAll('[role^="menuitem"]')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation(); // only the menu closes, not the page
      setOpen(false);
      buttonRef.current?.focus({ preventScroll: true });
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      items[(i + step + items.length) % items.length]?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  const title = sleep
    ? `Sleep timer: ${sleep.atEnd ? 'stops after this video' : `${left} left`}`
    : 'Sleep timer';

  return (
    <div ref={wrapRef} className="np-sleep relative flex">
      <button
        ref={buttonRef}
        type="button"
        className="ib ib-ghost relative"
        style={{ '--size': `${size}px` }}
        onClick={() => setOpen((o) => !o)}
        aria-pressed={!!sleep}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={title}
        title={title}
      >
        <SleepIcon size={18} />
        <span aria-hidden="true" className="np-label">{sleep ? (sleep.atEnd ? 'After this' : left) : 'Sleep'}</span>
        {sleep ? <span aria-hidden="true" className="ib-count">{left}</span> : null}
      </button>
      {open ? (
        <div ref={menuRef} role="menu" aria-label="Sleep timer" className="cp-menu" onKeyDown={onMenuKey}>
          <div className="cp-menu-grab" aria-hidden="true"><span /></div>
          <div className="cp-menu-title">Pause playback after…</div>
          {SLEEP_CHOICES.map((c) => (
            <button key={c.value} type="button" role="menuitemradio" aria-checked={current === c.value} className="cp-menu-item" onClick={() => choose(c.value)}>
              {c.label}
            </button>
          ))}
          {sleep ? (
            <>
              <div className="cp-menu-sep" aria-hidden="true" />
              <button type="button" role="menuitem" className="cp-menu-item" onClick={() => choose(null)}>Turn off</button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
