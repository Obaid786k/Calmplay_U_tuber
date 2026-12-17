import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { usePlayer } from '@/features/player/PlayerProvider';
import { buildMix, hashSeed } from '@/features/mix/mix';

/**
 * "Mix for you" for the playing video (see mix.js). Live: adding a mix video to the queue takes
 * it out of the mix. `refresh()` = "New mix". `pages` > 1 loads more (Suggestions' endless list):
 * the first cards stay as they were and more follow; `hasMore` = there are still some to show.
 * @returns {{ mix: ReturnType<typeof buildMix> | null, refresh: () => void, hasMore: boolean, round: number }}
 */
export function useMix(size = 12, { pages = 1 } = {}) {
  const { current } = usePlayer();
  const [round, setRound] = useState(0);
  const data = useLiveQuery(async () => {
    const [history, playlistItems, playlists, queue] = await Promise.all([
      db.history.toArray(), db.playlistItems.toArray(), db.playlists.toArray(), db.queue.toArray(),
    ]);
    return { history, playlistItems, playlistNames: new Map(playlists.map((p) => [p.id, p.name])), queued: queue.map((r) => r.videoId) };
  }, [], null);

  const day = new Date().toDateString();
  const currentId = current?.id ?? '';
  const channel = current?.channelTitle ?? '';
  const { mix, hasMore } = useMemo(() => {
    if (!data) return { mix: null, hasMore: false };
    const args = {
      history: data.history,
      playlistItems: data.playlistItems,
      playlistNames: data.playlistNames,
      excludeIds: data.queued,
      current: currentId ? { id: currentId, channelTitle: channel } : null,
      seed: hashSeed(`${currentId}|${day}|${round}`),
    };
    // One more than shown, with the rest allowed in: tells whether another page has anything.
    const ahead = buildMix({ ...args, size: size * pages + 1, fillUp: true });
    const shown = pages > 1 ? ahead.slice(0, size * pages) : buildMix({ ...args, size });
    return { mix: shown, hasMore: ahead.length > shown.length };
  }, [data, currentId, channel, day, round, size, pages]);

  return { mix, refresh: () => setRound((r) => r + 1), hasMore, round };
}
