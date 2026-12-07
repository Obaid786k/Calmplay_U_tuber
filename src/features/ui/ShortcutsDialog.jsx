import Dialog from '@/components/ui/Dialog';
import { useUi } from '@/features/ui/UiProvider';
import { SHORTCUTS } from '@/features/ui/useShortcuts';

export default function ShortcutsDialog() {
  const { shortcutsOpen, setShortcutsOpen } = useUi();
  return (
    <Dialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} title="Keyboard shortcuts" labelledBy="shortcuts-title"
      footer={<button type="button" className="btn btn-primary" onClick={() => setShortcutsOpen(false)}>Done</button>}>
      <ul className="m-0 grid list-none grid-cols-1 gap-x-6 gap-y-2 p-0 sm:grid-cols-2">
        {SHORTCUTS.map(([k, label]) => (
          <li key={k} className="flex items-center justify-between gap-3 text-[13px]">
            <span>{label}</span><kbd>{k}</kbd>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
