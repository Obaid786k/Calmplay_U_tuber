import { useCallback } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { playlistRepo, itemToVideo } from '@/features/playlists/playlistRepo';
import { queueRepo } from '@/features/queue/queueRepo';
import { addToQueue, addedTitle } from '@/features/queue/useQueue';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useUi } from '@/features/ui/UiProvider';
import { notify } from '@/lib/notify';
import { MAX_QUEUE } from '@/config/app';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Every playlist with count / length / thumbnails, live. null while loading. */
export function usePlaylistSummaries() {
  return useLiveQuery(() => playlistRepo.summaries(), [], null);
}

/** One playlist and its videos, live. undefined while loading, null when it doesn't exist. */
export function usePlaylist(id) {
  return useLiveQuery(async () => {
    if (!id) return null;
    const playlist = await playlistRepo.get(id);
    if (!playlist) return null;
    return { playlist, items: await playlistRepo.items(id) };
  }, [id]);
}

/** Shuffled copy (Fisher–Yates). */
function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** The playlist actions, each with its toast (and Undo where something is removed). */
export function usePlaylistActions() {
  const { playNow } = usePlayer();
  const { openPlaylist, closePlaylist } = useUi();

  const create = useCallback(async (name, videos = [], { open = false } = {}) => {
    try {
      const { id, added } = await playlistRepo.create(name, videos);
      const label = (await playlistRepo.get(id))?.name ?? name;
      notify.success(videos.length ? `Saved to ${label}` : `Created ${label}`, {
        id: 'playlist-save',
        detail: videos.length ? plural(added, 'video') : undefined,
        action: open ? undefined : { label: 'Open', onClick: () => openPlaylist(id) },
      });
      if (open) openPlaylist(id);
      return id;
    } catch (err) {
      notify.warning("Couldn't create the playlist", { id: 'playlist-save', detail: err.message });
      return null;
    }
  }, [openPlaylist]);

  const addTo = useCallback(async (id, videos, name) => {
    const r = await playlistRepo.addVideos(id, videos);
    if (r.full) notify.warning(`${name} is full`, { id: 'playlist-save', detail: 'A playlist holds up to 500 videos.' });
    else if (r.added) notify.success(`Saved to ${name}`, { id: 'playlist-save', detail: videos.length > 1 ? plural(r.added, 'video') : undefined, action: { label: 'Open', onClick: () => openPlaylist(id) } });
    else notify.info(`Already in ${name}`, { id: 'playlist-save' });
    return r;
  }, [openPlaylist]);

  const removeFrom = useCallback(async (id, videoIds, name) => {
    const removed = await playlistRepo.removeVideos(id, videoIds);
    if (!removed.length) return;
    notify.info(removed.length > 1 ? `Removed ${removed.length} videos from ${name}` : `Removed from ${name}`, {
      id: 'playlist-removed',
      action: { label: 'Undo', onClick: () => playlistRepo.restoreItems(removed) },
    });
  }, []);

  const remove = useCallback(async (id) => {
    const removed = await playlistRepo.remove(id);
    closePlaylist();
    notify.info(`Deleted ${removed.playlist?.name ?? 'playlist'}`, { id: 'playlist-deleted', action: { label: 'Undo', onClick: () => playlistRepo.restore(removed) } });
  }, [closePlaylist]);

  /**
   * Play the videos: the first one now, the rest right after it (in this order, or shuffled).
   * The queue holds 50, so a longer list plays its first 50.
   */
  const playVideos = useCallback(async (videos, { shuffle = false } = {}) => {
    const playable = videos.filter((v) => v.embeddable !== false && v.liveStatus !== 'upcoming');
    if (!playable.length) { notify.info('Nothing here can play in Calmplay', { id: 'playlist-play' }); return; }
    const order = shuffle ? shuffled(playable) : playable;
    await playNow(order[0]);
    const rest = order.slice(1);
    if (!rest.length) return;
    const r = await queueRepo.addMany(rest, { next: true });
    const waiting = r.added + r.duplicates;
    if (r.full) notify.warning(`Playing · ${r.added} more queued`, { id: 'playlist-play', detail: `The queue holds ${MAX_QUEUE} videos.` });
    else notify.success(shuffle ? 'Shuffling' : 'Playing', { id: 'playlist-play', detail: `${plural(waiting, 'video')} up next` });
  }, [playNow]);

  const queueVideos = useCallback(async (videos) => {
    const r = await addToQueue(videos);
    if (r.full) notify.warning(`Your queue is full (${MAX_QUEUE} videos)`, { id: 'queue-full', detail: r.added ? `${plural(r.added, 'video')} added.` : 'Play or remove some to make room.' });
    else if (r.added) notify.success(addedTitle(r.added, r.next), { id: 'added' });
    else if (r.duplicates) notify.info('Already in your queue', { id: 'dupe' });
  }, []);

  return { create, addTo, removeFrom, remove, rename: playlistRepo.rename, playVideos, queueVideos };
}

export { itemToVideo };
