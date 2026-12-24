import { RefreshIcon } from '@/components/icons';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useSetting } from '@/features/settings/settingsRepo';
import { applyUpdate, useUpdateState } from '@/features/pwa/updateStore';

/**
 * "Update available" — a small card at the top of Settings while a new version is waiting
 * (the dot on Settings leads here). The pattern of a phone's own Settings: one quiet card above
 * everything else, icon · what it is · one action. It slides in once and its icon glows twice,
 * then stays still until you update — no Later, no nagging; it goes away once the app has updated.
 */
export default function UpdateCard() {
  const { ready } = useUpdateState();
  const { current } = usePlayer();
  const [resume] = useSetting('resumeOnStart');
  if (!ready) return null;
  return (
    <div role="status" aria-live="polite" data-update-card className="update-card">
      <span className="update-card-icon" aria-hidden="true"><RefreshIcon size={18} strokeWidth={2} /></span>
      <div className="min-w-0 flex-1">
        <div className="update-card-title">Update available</div>
        <div className="update-card-detail">
          A new version of Calmplay is ready. Updating takes a second{current ? (resume ? ' — your video carries on' : ' — your place in the video is kept') : ''}.
        </div>
      </div>
      <button type="button" className="btn btn-primary update-card-action" onClick={applyUpdate}>Update</button>
    </div>
  );
}
