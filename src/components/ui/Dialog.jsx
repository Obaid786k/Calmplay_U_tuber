import { useEffect, useRef } from 'react';

/** Native <dialog> modal: focus is trapped by the browser, Esc closes, focus returns to the trigger. */
export default function Dialog({ open, onClose, title, children, footer, labelledBy = 'dialog-title' }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className="m-auto w-[min(440px,calc(100vw-32px))] rounded-2xl border border-line-strong bg-surface-raised p-0 text-ink shadow-float backdrop:bg-black/50"
    >
      {open ? (
        <div className="flex flex-col gap-4 p-5">
          <h2 id={labelledBy} className="m-0 text-base font-bold">{title}</h2>
          <div className="text-sm text-ink-2">{children}</div>
          {footer ? <div className="flex justify-end gap-2">{footer}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
}
