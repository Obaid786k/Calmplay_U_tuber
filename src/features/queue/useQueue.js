import { useCallback } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { queueRepo } from '@/features/queue/queueRepo';
import { settingsRepo } from '@/features/settings/settingsRepo';
import { notify } from '@/lib/notify';
import { MAX_QUEUE } from '@/config/app';

/**
 * Shuffle with a toast and Undo (back to the order before). Plain function so the keyboard
 * shortcut can use it without subscribing.
 */
export async function shuffleQueue() {
  const before = (await queueRepo.all()).map((r) => r.id);
  const n = await queueRepo.shuffle();
  if (n) notify.info('Queue shuffled', { action: { label: 'Undo', onClick: () => queueRepo.restoreOrder(before) }, id: 'shuffled' });
  else notify.info('Add at least two videos to shuffle', { id: 'shuffled' });
}

/**
 * Add videos where the "Adding to the queue" setting says: at the top, right under the playing
 * video (default — "Play next"; one already queued moves up) or at the end. Every "Add to queue"
 * in the app goes through here, so it's the same from everywhere.
 */
export async function addToQueue(videos) {
  const next = (await settingsRepo.get('queueAddMode')) !== 'end';
  return queueRepo.addMany(videos, { next });
}

/** The toast title for videos just added. */
export function addedTitle(added, next) {
  if (next) return added > 1 ? `${added} videos will play next` : 'Will play next';
  return added > 1 ? `Added ${added} videos to queue` : 'Added to queue';
}

/** Live queue rows (updates across tabs) + the actions the UI needs. */
export function useQueue() {
  const rows = useLiveQuery(() => queueRepo.all(), [], null);

  const remove = useCallback(async (id) => {
    const removed = await queueRepo.remove(id);
    notify.info('Removed from queue', { action: { label: 'Undo', onClick: () => queueRepo.restore(removed) }, id: 'q-removed' });
  }, []);

  const removeMany = useCallback(async (ids) => {
    const removed = await queueRepo.removeMany(ids);
    if (!removed.length) return;
    notify.info(`Removed ${removed.length} video${removed.length === 1 ? '' : 's'} from queue`, { action: { label: 'Undo', onClick: () => queueRepo.restore(removed) }, id: 'q-removed' });
  }, []);

  const clear = useCallback(async () => {
    const removed = await queueRepo.clear();
    if (!removed.length) return;
    notify.info('Queue cleared', { action: { label: 'Undo', onClick: () => queueRepo.restore(removed) }, id: 'q-cleared' });
  }, []);

  const add = useCallback(async (videos) => {
    const r = await addToQueue(videos);
    if (r.full) notify.warning(`Your queue is full (${MAX_QUEUE} videos)`, { id: 'queue-full', detail: 'Play or remove some to make room.' });
    else if (r.added > 1) notify.success(addedTitle(r.added, r.next), { id: 'added' });
    else if (r.added === 1) notify.success(addedTitle(1, r.next), { detail: videos[0].title, id: 'added' });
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
    removeMany,
    clear,
    reorder: queueRepo.reorder,
    shuffle: shuffleQueue,
  };
}
