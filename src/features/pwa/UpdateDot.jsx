import { useUpdateState } from '@/features/pwa/updateStore';

/**
 * The small "update ready" dot (a Material 3 small badge) — one look everywhere it appears:
 * Settings in the rail and the phone bar, the App chip in Settings, and the Updates row.
 * It shows while a new version is waiting and goes away once the app has updated. Screen readers hear "update ready".
 */
export default function UpdateDot({ inline = false }) {
  const { ready } = useUpdateState();
  if (!ready) return null;
  return (
    <span data-update-dot className={inline ? 'update-dot update-dot-inline' : 'update-dot'}>
      <span className="sr-only">, update ready</span>
    </span>
  );
}
