import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshIcon } from '@/components/icons';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useSetting } from '@/features/settings/settingsRepo';
import {
  connectUpdates, setUpdateReady, checkForUpdate, applyUpdate, dismissUpdate, useUpdateState,
} from '@/features/pwa/updateStore';

export { checkForUpdate } from '@/features/pwa/updateStore';

const EVERY_MS = 30 * 60_000;   // look for a new version this often while the app is open…
const ON_RETURN_MS = 5 * 60_000; // …and when you come back to it, if the last look is this old

/**
 * Connects the service worker to the update store and looks for new versions on its own
 * (start, every 30 min, coming back to the app). Never reloads by itself: UpdateBanner asks.
 */
export default function UpdatePrompt() {
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, r) { connectUpdates(r, null); },
  });

  useEffect(() => { connectUpdates(undefined, updateServiceWorker); }, [updateServiceWorker]);
  useEffect(() => { setUpdateReady(!!needRefresh); }, [needRefresh]);

  useEffect(() => {
    let last = Date.now();
    const look = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      last = Date.now();
      checkForUpdate({ quiet: true });
    };
    const id = setInterval(look, EVERY_MS);
    const onVisible = () => { if (document.visibilityState === 'visible' && Date.now() - last > ON_RETURN_MS) look(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  return null;
}

/**
 * "A new version is ready — Update": a strip under the top bar (home and every page) that stays
 * until you choose. Later hides it until the next check finds the update again (or Settings →
 * Updates). Update reloads once; with "Continue playing on reload" the video carries on.
 */
export function UpdateBanner() {
  const { ready, dismissed } = useUpdateState();
  const { current } = usePlayer();
  const [resume] = useSetting('resumeOnStart');
  if (!ready || dismissed) return null;
  const detail = current && resume
    ? 'Updating reloads the app — your video carries on from where it is.'
    : 'Updating reloads the app; it takes a second.';
  return (
    <div role="status" aria-live="polite" data-update-banner className="update-banner">
      <span className="update-banner-icon" aria-hidden="true"><RefreshIcon size={16} strokeWidth={2} /></span>
      <div className="min-w-0 flex-1">
        <div className="update-banner-title">A new version of Calmplay is ready</div>
        <div className="update-banner-detail">{detail}</div>
      </div>
      <div className="update-banner-actions">
        <button type="button" className="btn btn-ghost" onClick={dismissUpdate}>Later</button>
        <button type="button" className="btn btn-primary" onClick={applyUpdate}>Update</button>
      </div>
    </div>
  );
}
