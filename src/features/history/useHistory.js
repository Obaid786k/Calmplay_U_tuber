import { useCallback } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { historyRepo } from '@/features/history/historyRepo';
import { notify } from '@/lib/notify';

/** Your history, newest first, live. `latest`: only that many — for lists that show just a few. */
export function useHistory({ latest = null } = {}) {
  const rows = useLiveQuery(() => (latest ? historyRepo.latest(latest) : historyRepo.all()), [latest], null);

  const remove = useCallback(async (videoId) => {
    const removed = await historyRepo.remove(videoId);
    notify.info('Removed from history', { action: { label: 'Undo', onClick: () => historyRepo.restore(removed) }, id: 'h-removed' });
  }, []);

  const removeMany = useCallback(async (videoIds) => {
    const removed = await historyRepo.removeMany(videoIds);
    if (!removed.length) return;
    notify.info(`Removed ${removed.length} video${removed.length === 1 ? '' : 's'} from history`, { action: { label: 'Undo', onClick: () => historyRepo.restore(removed) }, id: 'h-removed' });
  }, []);

  const clear = useCallback(async () => {
    const removed = await historyRepo.clear();
    if (!removed.length) return;
    notify.info('History cleared', { action: { label: 'Undo', onClick: () => historyRepo.restore(removed) }, id: 'h-cleared' });
  }, []);

  return { rows: rows ?? [], loading: rows === null, remove, removeMany, clear };
}

/** Videos played since the start of this month, for the profile tooltip. */
export function useMonthCount() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  return useLiveQuery(() => historyRepo.countSince(start), [start], 0);
}
