import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { connectUpdates, setUpdateReady, checkForUpdate } from '@/features/pwa/updateStore';

export { checkForUpdate } from '@/features/pwa/updateStore';

const EVERY_MS = 30 * 60_000;   // look for a new version this often while the app is open…
const ON_RETURN_MS = 5 * 60_000; // …and when you come back to it, if the last look is this old

/**
 * Connects the service worker to the update store and looks for new versions on its own
 * (start, every 30 min, coming back to the app). Never reloads by itself: a dot on Settings
 * (UpdateDot) and a card at the top of Settings (UpdateCard) ask.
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
