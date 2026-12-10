import { CheckIcon, SelectIcon } from '@/components/icons';

/** The tick box used on rows in selection mode (and "select all" in the bar). */
export function SelectBox({ checked, mixed = false, onToggle, label }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={mixed ? 'mixed' : !!checked}
      aria-label={label}
      className="sel-box"
      onClick={(e) => { e.stopPropagation(); onToggle(e); }}
    >
      {checked || mixed ? <CheckIcon size={13} strokeWidth={3} /> : null}
    </button>
  );
}

/** "Select" — the button that starts selection mode in a list header. */
export function SelectButton({ sel, disabled, size = '32px' }) {
  return (
    <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': size }} onClick={() => sel.start()} disabled={disabled} aria-label="Select videos" title="Select">
      <SelectIcon size={16} />
    </button>
  );
}

/**
 * Replaces a list's header while selecting: select all · "3 selected" · the list's actions · Done.
 * Actions get the selection; they're disabled while nothing is ticked.
 * @param {{ sel: ReturnType<import('./useSelection').useSelection>, total: number, actions: Array<{ label: string, Icon: any, onClick: () => void, danger?: boolean }>, compact?: boolean }} props
 */
export default function SelectionBar({ sel, total, actions, compact = false }) {
  const none = sel.count === 0;
  return (
    <div role="toolbar" aria-label="Selected videos" className="sel-bar">
      <SelectBox
        checked={sel.allSelected}
        mixed={!sel.allSelected && sel.count > 0}
        onToggle={() => (sel.allSelected ? sel.clear() : sel.selectAll())}
        label={sel.allSelected ? 'Select none' : `Select all ${total}`}
      />
      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold" aria-live="polite">
        {none ? 'Select videos' : `${sel.count} selected`}
      </span>
      <div className="flex shrink-0 items-center gap-0.5">
        {actions.map(({ label, Icon, onClick, danger }) => (
          <button
            key={label}
            type="button"
            className={`ib ${danger ? 'ib-danger' : 'ib-ghost'}`}
            style={{ '--size': compact ? '32px' : '34px' }}
            onClick={onClick}
            disabled={none}
            aria-label={label}
            title={label}
          >
            <Icon size={16} />
          </button>
        ))}
      </div>
      <button type="button" className="btn btn-ghost h-8 px-2.5 text-[13px]" onClick={sel.stop} title="Done  Esc">Done</button>
    </div>
  );
}
