import { useCallback } from 'react';
import { api } from '@/lib/apiClient';
import { extractVideos, thumbnailUrl } from '@/lib/youtubeUrl';
import { queueRepo } from '@/features/queue/queueRepo';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useUi } from '@/features/ui/UiProvider';
import { notify } from '@/lib/notify';
import { MAX_QUEUE, MAX_LINKS_PER_PASTE } from '@/config/app';

/** A stub when details can't be fetched — playback never waits for metadata. */
function stub({ videoId, startSeconds }) {
  return { id: videoId, title: 'YouTube video', channelTitle: '', thumbnailUrl: thumbnailUrl(videoId), durationSec: 0, unresolved: true, startSeconds };
}

/**
 * Paste-to-play. mode:
 *  'auto'  — nothing loaded: 1st link plays, rest queue; something loaded: all queue
 *  'play'  — 1st link plays now, rest queue
 *  'queue' — everything goes to the queue
 * @returns {Promise<{ ok: boolean, played?: boolean, message?: string }>} message is an inline error for the input
 */
export function useAddLinks() {
  const { current, playNow } = usePlayer();
  const { setView } = useUi();

  return useCallback(async (text, mode = 'auto') => {
    const { items, invalid, playlists, truncated } = extractVideos(text);
    if (!items.length) {
      if (playlists) {
        notify.info("Playlist links aren't supported yet", { detail: 'Paste a video link.', id: 'playlist' });
        return { ok: false };
      }
      return { ok: false, message: "That doesn't look like a YouTube video link." };
    }
    if (truncated) notify.warning(`Only the first ${MAX_LINKS_PER_PASTE} links were used`, { id: 'too-many' });

    if (items.length === 1 && current?.id === items[0].videoId && mode !== 'queue') {
      notify.info('Already playing', { id: 'already-playing' });
      return { ok: true };
    }

    // Resolve details in one call; fall back to stubs if the server can't answer.
    let videos;
    let unavailable = 0;
    try {
      const res = await api.videos(items.map((i) => i.videoId));
      const byId = Object.fromEntries(res.items.map((v) => [v.id, v]));
      unavailable = res.notFound?.length ?? 0;
      videos = items.filter((i) => byId[i.videoId]).map((i) => ({ ...byId[i.videoId], startSeconds: i.startSeconds }));
    } catch {
      videos = items.map(stub);
    }
    if (!videos.length) {
      notify.warning(items.length > 1 ? "Those videos aren't available" : "That video isn't available", { id: 'unavailable' });
      return { ok: false };
    }

    const shouldPlay = mode === 'play' || (mode === 'auto' && !current);
    const toPlay = shouldPlay ? videos[0] : null;
    const toQueue = (shouldPlay ? videos.slice(1) : videos).filter((v) => v.id !== current?.id && v.id !== toPlay?.id);

    if (toPlay) playNow(toPlay);

    let added = 0;
    let duplicates = 0;
    if (toQueue.length) {
      const r = await queueRepo.addMany(toQueue);
      added = r.added;
      duplicates = r.duplicates;
      if (r.full) notify.warning(`Your queue is full (${MAX_QUEUE} videos)`, { id: 'queue-full' });
    }

    const skipped = invalid + unavailable;
    const viewQueue = { label: 'View', onClick: () => setView('queue') };
    if (added && skipped) notify.warning(`Added ${added} · ${skipped} link${skipped > 1 ? 's' : ''} skipped`, { action: viewQueue, id: 'added' });
    else if (added > 1) notify.success(`Added ${added} videos to queue`, { action: viewQueue, id: 'added' });
    else if (added === 1) notify.success('Added to queue', { detail: toQueue[0].unresolved ? undefined : toQueue[0].title, action: viewQueue, id: 'added' });
    else if (!toPlay && duplicates) notify.info('Already in your queue', { id: 'dupe' });
    else if (toPlay && skipped) notify.warning(`${skipped} link${skipped > 1 ? 's' : ''} skipped`, { id: 'added' });

    return { ok: true, played: !!toPlay };
  }, [current, playNow, setView]);
}
