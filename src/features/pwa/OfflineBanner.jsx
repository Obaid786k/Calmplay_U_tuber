import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { OfflineIcon } from '@/components/icons';
import { notify } from '@/lib/notify';

export default function OfflineBanner() {
  const [online, setOnline] = useState(() => navigator.onLine);
  const qc = useQueryClient();
  const wasOffline = useRef(false);

  useEffect(() => {
    const up = () => {
      setOnline(true);
      if (wasOffline.current) {
        notify.success('Back online', { id: 'net' });
        qc.refetchQueries({ type: 'active' });
      }
      wasOffline.current = false;
    };
    const down = () => { setOnline(false); wasOffline.current = true; };
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, [qc]);

  if (online) return null;
  return (
    <div role="status" className="flex items-center justify-center gap-2 border-b border-line bg-warning-soft px-4 py-1.5 text-[13px] text-ink">
      <span className="text-warning"><OfflineIcon size={16} /></span>
      You're offline. Your queue and history are still here; videos need a connection.
    </div>
  );
}
