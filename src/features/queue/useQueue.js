import { useCallback } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { queueRepo } from '@/features/queue/queueRepo';
import { notify } from '@/lib/notify';
import { MAX_QUEUE } from '@/config/app';

/** Shuffle with a toast. Plain function so the keyboard shortcut can use it without subscribing. */
export async function shuffleQueue() {
  const n = await queueRepo.shuffle();
  if (n) notify.info('Queue shuffled', { id: 'shuffled' });
  else notify.info('Add at least two videos to shuffle', { id: 'shuffled' });
}

/** Live queue rows (updates across tabs) + the actions the UI needs. */
export function useQueue() {
  const rows = useLiveQuery(() => queueRepo.all(), [], null);

  const remove = useCallback(async (id) => {
    const removed = await queueRepo.remove(id);
    notify.info('Removed from queue', { action: { label: 'Undo', onClick: () => queueRepo.restore(removed) }, id: 'q-removed' });
  }, []);

  const clear = useCallback(async () => {
    const removed = await queueRepo.clear();
    if (!removed.length) return;
    notify.info('Queue cleared', { action: { label: 'Undo', onClick: () => queueRepo.restore(removed) }, id: 'q-cleared' });
  }, []);

  const add = useCallback(async (videos) => {
    const r = await queueRepo.addMany(videos);
    if (r.full) notify.warning(`Your queue is full (${MAX_QUEUE} videos)`, { id: 'queue-full' });
    else if (r.added > 1) notify.success(`Added ${r.added} videos to queue`, { id: 'added' });
    else if (r.added === 1) notify.success('Added to queue', { detail: videos[0].title, id: 'added' });
    else if (r.duplicates) notify.info('Already in your queue', { id: 'dupe' });
    return r;
  }, []);

  const totalSec = (rows ?? []).reduce((sum, r) => sum + (r.durationSec || 0), 0);

  return {
    rows: rows ?? [],
    loading: rows === null,
    totalSec,
    add,
    remove,
    clear,
    reorder: queueRepo.reorder,
    shuffle: shuffleQueue,
  };
}
