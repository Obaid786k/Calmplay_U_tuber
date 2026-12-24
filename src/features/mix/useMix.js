import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { MIX_HISTORY_MAX } from '@/config/app';
import { historyRepo } from '@/features/history/historyRepo';
import { usePlayer } from '@/features/player/PlayerProvider';
import { cardOf, hashSeed, rankMix } from '@/features/mix/mix';

const TOGETHER_DAYS = 60; // look this many of its last days back…
const TOGETHER_MIN = 2;   // …and once on the same day is chance, not a habit

/** Videos watched on the days this one was watched → on how many of them (the log behind Stats). */
async function watchedTogether(videoId) {
  const days = [...new Set((await db.watch.where('videoId').equals(videoId).toArray()).map((r) => r.day))].sort().slice(-TOGETHER_DAYS);
  const together = new Map();
  if (days.length < TOGETHER_MIN) return together;
  for (const r of await db.watch.where('day').anyOf(days).toArray()) {
    if (r.videoId !== videoId) together.set(r.videoId, (together.get(r.videoId) ?? 0) + 1);
  }
  for (const [id, n] of together) if (n < TOGETHER_MIN) together.delete(id);
  return together;
}

/** What suggestions are made from: the latest videos in your history, and your playlists. */
async function readLibrary() {
  const [history, playlistItems, playlists] = await Promise.all([historyRepo.latest(MIX_HISTORY_MAX), db.playlistItems.toArray(), db.playlists.toArray()]);
  if (history.length === MIX_HISTORY_MAX && playlistItems.length) {
    // Playlist videos last played before those: their play counts, or they'd say "not played yet".
    const have = new Set(history.map((r) => r.videoId));
    const older = [...new Set(playlistItems.map((it) => it.videoId))].filter((id) => !have.has(id));
    history.push(...(await db.history.bulkGet(older)).filter(Boolean));
  }
  return { history, playlistItems, playlistNames: new Map(playlists.map((p) => [p.id, p.name])) };
}

/**
 * The playing video, with what's needed to find others like it. Read once per video, not live: the
 * watch log is written every few seconds while it plays. Until it's read, the one before stays.
 */
function useAbout(current, on) {
  const [about, setAbout] = useState(null);
  const { id = '', title = '', channelTitle = '', unresolved = false } = current ?? {};
  useEffect(() => {
    if (!on) return undefined;
    if (!id) { setAbout(null); return undefined; }
    let live = true;
    watchedTogether(id).catch(() => new Map()).then((together) => {
      if (live) setAbout({ current: { id, title, channelTitle, unresolved }, together });
    });
    return () => { live = false; };
  }, [on, id, title, channelTitle, unresolved]);
  return on ? about : null;
}

/**
 * "Mix for you" for the playing video (see mix.js). Live: adding a mix video to the queue takes
 * it out of the mix. `refresh()` = "New mix". `pages` > 1 loads more (Suggestions' endless list):
 * the first cards stay as they were and more follow; `hasMore` = there are still some to show.
 * `similar`: the videos most like the one playing first (`alike` = how many there are).
 * `on`: false = not on screen, nothing is read or worked out.
 * @returns {{ mix: ReturnType<typeof cardOf>[] | null, refresh: () => void, hasMore: boolean, round: number, alike: number, hasHistory: boolean }}
 */
export function useMix(size = 12, { pages = 1, similar = false, on = true } = {}) {
  const { current } = usePlayer();
  const [round, setRound] = useState(0);
  const about = useAbout(current, similar && on);
  const data = useLiveQuery(() => (on ? readLibrary() : null), [on], null);
  // On its own: adding to the queue doesn't read the whole history again.
  const queued = useLiveQuery(async () => (on ? (await db.queue.toArray()).map((r) => r.videoId) : null), [on], null);

  const day = new Date().toDateString();
  const currentId = current?.id ?? '';
  const channel = current?.channelTitle ?? '';
  const ranked = useMemo(() => {
    if (!on || !data || !queued || (similar && currentId && !about)) return null;
    const plain = currentId ? { id: currentId, channelTitle: channel } : null;
    const subject = similar ? about?.current ?? null : plain;
    return {
      subject,
      ...rankMix({
        ...data,
        excludeIds: [...queued, currentId],
        current: subject,
        similar,
        together: about?.together,
        shuffled: round > 0,
        seed: hashSeed(`${subject?.id ?? ''}|${day}|${round}`),
      }),
    };
  }, [on, data, queued, similar, about, currentId, channel, day, round]);

  const { mix, hasMore } = useMemo(() => {
    if (!ranked) return { mix: null, hasMore: false };
    const { list, varied, subject } = ranked;
    const shown = list.slice(0, pages > 1 ? size * pages : Math.min(size, varied));
    return { mix: shown.map((c) => cardOf(c, subject)), hasMore: list.length > shown.length };
  }, [ranked, size, pages]);

  return { mix, refresh: () => setRound((r) => r + 1), hasMore, round, alike: ranked?.alike ?? 0, hasHistory: !!data?.history.length };
}
