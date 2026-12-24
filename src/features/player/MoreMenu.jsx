import { useEffect, useRef, useState } from 'react';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useUi } from '@/features/ui/UiProvider';
import { watchUrl } from '@/lib/youtubeUrl';
import { CopyIcon, ExternalIcon, MiniPlayerIcon, MoreIcon } from '@/components/icons';

/**
 * Phones and tablets: "More" — the last button under the video — holds what's needed less often:
 * mini player, copy link, open on YouTube. A small menu (a bottom sheet on phones, .cp-menu).
 * From lg up those three have their own buttons, so this isn't shown.
 */
export default function MoreMenu() {
  const { current, copyLink } = usePlayer();
  const { toggleBrowse } = useUi();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!wrapRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', onDown, true);
    menuRef.current?.querySelector('[role="menuitem"]')?.focus({ preventScroll: true });
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [open]);

  const close = () => { setOpen(false); buttonRef.current?.focus({ preventScroll: true }); };
  const onMenuKey = (e) => {
    const items = [...menuRef.current.querySelectorAll('[role="menuitem"]')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation(); // only the menu closes, not the page
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div ref={wrapRef} className="np-more relative flex lg:hidden">
      <button ref={buttonRef} type="button" className="ib ib-ghost" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label="More actions" title="More">
        <MoreIcon size={18} />
        <span aria-hidden="true" className="np-label">More</span>
      </button>
      {open ? (
        <div ref={menuRef} role="menu" aria-label="More actions" className="cp-menu" onKeyDown={onMenuKey}>
          <div className="cp-menu-grab" aria-hidden="true"><span /></div>
          <button type="button" role="menuitem" className="cp-menu-item cp-menu-icon" onClick={() => { setOpen(false); toggleBrowse(); }}><MiniPlayerIcon size={18} />Mini player</button>
          <button type="button" role="menuitem" className="cp-menu-item cp-menu-icon" onClick={() => { close(); copyLink(); }}><CopyIcon size={18} />Copy link</button>
          <a role="menuitem" className="cp-menu-item cp-menu-icon" href={watchUrl(current.id)} target="_blank" rel="noopener noreferrer" onClick={close}><ExternalIcon size={18} />Open on YouTube</a>
        </div>
      ) : null}
    </div>
  );
}
