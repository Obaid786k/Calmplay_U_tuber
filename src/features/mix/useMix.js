import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { usePlayer } from '@/features/player/PlayerProvider';
import { buildMix, hashSeed } from '@/features/mix/mix';

/**
 * "Mix for you" for the playing video (see mix.js). Live: adding a mix video to the queue takes
 * it out of the mix. `refresh()` = "New mix".
 * @returns {{ mix: ReturnType<typeof buildMix> | null, refresh: () => void }}
 */
export function useMix(size = 12) {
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
  const mix = useMemo(() => (data ? buildMix({
    history: data.history,
    playlistItems: data.playlistItems,
    playlistNames: data.playlistNames,
    excludeIds: data.queued,
    current: currentId ? { id: currentId, channelTitle: channel } : null,
    seed: hashSeed(`${currentId}|${day}|${round}`),
    size,
  }) : null), [data, currentId, channel, day, round, size]);

  return { mix, refresh: () => setRound((r) => r + 1) };
}
