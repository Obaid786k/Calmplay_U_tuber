import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { notify } from '@/lib/notify';
import { allowLeave } from '@/lib/leaveGuard';

let registration = null;

/** Manual "Check for update" from Settings. */
export async function checkForUpdate() {
  if (!registration) { notify.info("Updates aren't available in this browser", { id: 'update-check' }); return; }
  notify.info('Checking for updates', { id: 'update-check' });
  try { await registration.update(); } catch { /* offline */ }
}

/** Never reloads under a playing video: the user chooses when to refresh. */
export default function UpdatePrompt() {
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, r) { registration = r ?? null; },
  });

  useEffect(() => {
    if (!needRefresh) return;
    notify.info('A new version is ready', {
      id: 'update',
      action: { label: 'Refresh', onClick: () => { allowLeave(); updateServiceWorker(true); } },
    });
  }, [needRefresh, updateServiceWorker]);

  return null;
}
