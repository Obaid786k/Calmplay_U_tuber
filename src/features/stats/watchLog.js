import { useEffect, useRef } from 'react';
import { db } from '@/lib/db';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useSettings } from '@/features/settings/settingsRepo';
import { WATCH_FLUSH_MS, WATCH_MAX_STEP_S } from '@/config/app';

/*
  The watch-time log behind Stats. While a video PLAYS, the time is added to one row per local
  day and video — { key: 'YYYY-MM-DD|videoId', day, videoId, channelId, seconds, plays }. Paused,
  loading or buffering time doesn't count. No titles are kept here (Stats reads them from your
  history), so nothing in this table ever needs refreshing or expires.
*/

const pad = (n) => String(n).padStart(2, '0');
/** Local calendar day: "2026-12-11". */
export const dayKey = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const watchRepo = {
  /** Add watched seconds (and, for a new start, a play) to today's row for this video. */
  async add({ videoId, channelId = '', seconds = 0, plays = 0, at = Date.now() }) {
    const secs = Math.max(0, Math.round(seconds));
    if (!videoId || (!secs && !plays)) return;
    const day = dayKey(at);
    const key = `${day}|${videoId}`;
    await db.transaction('rw', db.watch, async () => {
      const prev = await db.watch.get(key);
      await db.watch.put({
        key, day, videoId,
        channelId: channelId || prev?.channelId || '',
        seconds: (prev?.seconds ?? 0) + secs,
        plays: (prev?.plays ?? 0) + plays,
      });
    });
  },
  /** Rows from `fromDay` on ("YYYY-MM-DD" sorts like a date). */
  since: (fromDay) => db.watch.where('day').aboveOrEqual(fromDay).toArray(),
  count: () => db.watch.count(),
  clear: () => db.watch.clear(),
};

/**
 * Mounted once (AppEffects). Counts the time a video is actually playing, writing every
 * WATCH_FLUSH_MS and whenever playback stops, the video changes or the tab is hidden. Off when
 * Stats or history is switched off in Settings.
 */
export function WatchLogger() {
  const { current, status } = usePlayer();
  const { settings, loaded } = useSettings();
  const enabled = loaded && settings.statsEnabled !== false && settings.historyEnabled !== false;
  const seg = useRef(null);       // { videoId, channelId, since }
  const lastPlay = useRef(null);  // the video a play was last counted for

  const flush = (now = Date.now()) => {
    const s = seg.current;
    if (!s) return;
    const step = Math.min(WATCH_MAX_STEP_S, Math.max(0, (now - s.since) / 1000));
    s.since = now;
    if (step >= 1) watchRepo.add({ videoId: s.videoId, channelId: s.channelId, seconds: step, at: now }).catch(() => {});
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;

  const playing = enabled && status === 'playing' && !!current?.id;
  const videoId = current?.id;
  const channelId = current?.channelId ?? '';

  useEffect(() => {
    if (!playing) {
      flushRef.current();
      seg.current = null;
      return undefined;
    }
    if (seg.current?.videoId !== videoId) {
      flushRef.current();
      seg.current = { videoId, channelId, since: Date.now() };
    }
    if (lastPlay.current !== videoId) {
      lastPlay.current = videoId;
      watchRepo.add({ videoId, channelId, plays: 1 }).catch(() => {});
    }
    const t = setInterval(() => flushRef.current(), WATCH_FLUSH_MS);
    return () => clearInterval(t);
  }, [playing, videoId, channelId]);

  // A new video (or the same one started again after it ended) counts as a new play.
  useEffect(() => { if (status === 'ended' || status === 'idle') lastPlay.current = null; }, [status]);

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flushRef.current(); };
    const onPageHide = () => flushRef.current();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      flushRef.current();
    };
  }, []);

  return null;
}
