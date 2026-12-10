import { useEffect, useState } from 'react';
import { usePlayer } from '@/features/player/PlayerProvider';

/**
 * The playing video's time, read from the player every `everyMs` while `active` and the tab is
 * visible: { position, duration, rate } in seconds, or null (nothing loaded, live, not ready).
 * The YouTube player has no "time changed" event, so polling is the standard way.
 */
export function usePlaybackClock(active = true, everyMs = 1000) {
  const { getTimes, current } = usePlayer();
  const [times, setTimes] = useState(null);

  useEffect(() => {
    if (!active || !current) { setTimes(null); return undefined; }
    const read = () => {
      if (document.visibilityState !== 'visible') return;
      const t = getTimes();
      setTimes((prev) => (
        prev && t && Math.abs(prev.position - t.position) < 0.05 && prev.duration === t.duration && prev.rate === t.rate ? prev : t
      ));
    };
    read();
    const id = setInterval(read, everyMs);
    document.addEventListener('visibilitychange', read);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', read); };
  }, [active, current, everyMs, getTimes]);

  return times;
}

/**
 * When the video will end at this speed, from now: { endsAt (ms timestamp), leftSec (real
 * seconds left) } — or null when it can't be known (live, no duration yet).
 */
export function endsAtFrom(times, now = Date.now()) {
  if (!times || !(times.duration > 0)) return null;
  const rate = times.rate > 0 ? times.rate : 1;
  const leftSec = Math.max(0, (times.duration - times.position) / rate);
  return { endsAt: now + leftSec * 1000, leftSec };
}
