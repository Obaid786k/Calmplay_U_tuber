import { useCallback } from 'react';
import { api } from '@/lib/apiClient';
import { extractVideos, thumbnailUrl } from '@/lib/youtubeUrl';
import { fetchPlaylistVideoIds } from '@/lib/youtubePlaylist';
import { addToQueue, addedTitle } from '@/features/queue/useQueue';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useUi } from '@/features/ui/UiProvider';
import { notify } from '@/lib/notify';
import { MAX_QUEUE, MAX_LINKS_PER_PASTE } from '@/config/app';

const IDS_PER_REQUEST = 50;       // the API's limit for /videos?ids=
const MAX_PLAYLISTS_PER_PASTE = 3;

/** A stub when details can't be fetched — playback never waits for metadata. */
function stub({ videoId, startSeconds }) {
  return { id: videoId, title: 'YouTube video', channelTitle: '', thumbnailUrl: thumbnailUrl(videoId), durationSec: 0, unresolved: true, startSeconds };
}

/**
 * Details for many videos, 50 per request. A request that fails → stubs for those (the app never
 * waits on metadata); videos the server says don't exist are left out and counted.
 * @returns {Promise<{ videos: object[], unavailable: number }>}
 */
async function resolveDetails(items) {
  const chunks = [];
  for (let i = 0; i < items.length; i += IDS_PER_REQUEST) chunks.push(items.slice(i, i + IDS_PER_REQUEST));
  const parts = await Promise.all(chunks.map(async (chunk) => {
    try {
      const res = await api.videos(chunk.map((i) => i.videoId));
      const byId = Object.fromEntries(res.items.map((v) => [v.id, v]));
      return {
        videos: chunk.filter((i) => byId[i.videoId]).map((i) => ({ ...byId[i.videoId], startSeconds: i.startSeconds })),
        unavailable: res.notFound?.length ?? 0,
      };
    } catch {
      return { videos: chunk.map(stub), unavailable: 0 };
    }
  }));
  return { videos: parts.flatMap((p) => p.videos), unavailable: parts.reduce((n, p) => n + p.unavailable, 0) };
}

/** The videos of the pasted playlist link(s), after the single videos, without repeats. */
async function expandPlaylists(items, playlistIds) {
  notify.info(playlistIds.length > 1 ? 'Opening the playlists…' : 'Opening the playlist…', { id: 'playlist' });
  const seen = new Set(items.map((i) => i.videoId));
  const extra = [];
  let failed = 0;
  for (const listId of playlistIds.slice(0, MAX_PLAYLISTS_PER_PASTE)) {
    try {
      for (const videoId of await fetchPlaylistVideoIds(listId)) {
        if (!seen.has(videoId)) { seen.add(videoId); extra.push({ videoId, startSeconds: 0 }); }
      }
    } catch {
      failed += 1;
    }
  }
  return { extra: extra.slice(0, MAX_QUEUE), failed };
}

/**
 * Paste-to-play. Video links and playlist links (youtube.com/playlist?list=…). mode:
 *  'auto'  — nothing on: 1st video plays, rest queue; something on (playing or paused): all queue
 *  'play'  — 1st video plays now, rest queue
 *  'queue' — everything goes to the queue
 * @returns {Promise<{ ok: boolean, played?: boolean, message?: string }>} message is an inline error for the input
 */
export function useAddLinks() {
  const { current, status, playNow } = usePlayer();
  // Nothing is on: no video, or one that's only standing there — ready where you left off after
  // opening the app, finished, or failed. A pasted link plays then.
  const nothingOn = !current || ['idle', 'cued', 'ended', 'error'].includes(status);
  const { setView } = useUi();

  return useCallback(async (text, mode = 'auto') => {
    const { items: links, invalid, playlistIds, truncated } = extractVideos(text);
    if (!links.length && !playlistIds.length) return { ok: false, message: "That doesn't look like a YouTube video link." };
    if (truncated) notify.warning(`Only the first ${MAX_LINKS_PER_PASTE} links were used`, { id: 'too-many' });

    if (!playlistIds.length && links.length === 1 && current?.id === links[0].videoId && mode !== 'queue' && !nothingOn) {
      notify.info('Already playing', { id: 'already-playing' });
      return { ok: true };
    }

    let items = links;
    let fromPlaylist = 0;
    let playlistFailed = 0;
    if (playlistIds.length) {
      const { extra, failed } = await expandPlaylists(links, playlistIds);
      items = [...links, ...extra];
      fromPlaylist = extra.length;
      playlistFailed = failed;
      if (!items.length) {
        notify.warning(playlistIds.length > 1 ? "Couldn't open those playlists" : "Couldn't open that playlist", { detail: 'It may be private or empty.', id: 'playlist' });
        return { ok: false };
      }
    }

    // Resolve details (50 per call); fall back to stubs if the server can't answer.
    const { videos, unavailable } = await resolveDetails(items);
    if (!videos.length) {
      notify.warning(items.length > 1 ? "Those videos aren't available" : "That video isn't available", { id: playlistIds.length ? 'playlist' : 'unavailable' });
      return { ok: false };
    }

    const shouldPlay = mode === 'play' || (mode === 'auto' && nothingOn);
    const toPlay = shouldPlay ? videos[0] : null;
    const toQueue = (shouldPlay ? videos.slice(1) : videos).filter((v) => v.id !== current?.id && v.id !== toPlay?.id);

    if (toPlay) await playNow(toPlay); // first, so "Play next" puts the rest right after it

    let added = 0;
    let duplicates = 0;
    let full = false;
    let next = false;
    if (toQueue.length) {
      const r = await addToQueue(toQueue);
      added = r.added;
      duplicates = r.duplicates;
      full = r.full;
      next = r.next;
    }

    const viewQueue = { label: 'View', onClick: () => setView('queue') };
    if (playlistIds.length) {
      // One toast that replaces "Opening the playlist…".
      const total = added + (toPlay ? 1 : 0);
      const notes = [
        full ? `queue full (${MAX_QUEUE})` : null,
        duplicates ? `${duplicates} already queued` : null,
        playlistFailed ? `${playlistFailed} playlist${playlistFailed > 1 ? 's' : ''} couldn't be opened` : null,
      ].filter(Boolean).join(' · ');
      const title = total
        ? `Added ${total} video${total === 1 ? '' : 's'}${fromPlaylist ? ' from the playlist' : ''}`
        : duplicates ? 'Already in your queue' : 'Nothing new to add';
      (full || playlistFailed ? notify.warning : notify.success)(title, { detail: notes || undefined, action: viewQueue, id: 'playlist' });
      return { ok: true, played: !!toPlay };
    }

    if (full) notify.warning(`Your queue is full (${MAX_QUEUE} videos)`, { id: 'queue-full', detail: 'Play or remove some to make room.' });
    const skipped = invalid + unavailable;
    if (added && skipped) notify.warning(`Added ${added} · ${skipped} link${skipped > 1 ? 's' : ''} skipped`, { action: viewQueue, id: 'added' });
    else if (added > 1) notify.success(addedTitle(added, next), { action: viewQueue, id: 'added' });
    else if (added === 1) notify.success(addedTitle(1, next), { detail: toQueue[0].unresolved ? undefined : toQueue[0].title, action: viewQueue, id: 'added' });
    else if (!toPlay && duplicates) notify.info('Already in your queue', { id: 'dupe' });
    else if (toPlay && skipped) notify.warning(`${skipped} link${skipped > 1 ? 's' : ''} skipped`, { id: 'added' });

    return { ok: true, played: !!toPlay };
  }, [current, nothingOn, playNow, setView]);
}
