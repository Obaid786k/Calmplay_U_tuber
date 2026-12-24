import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/*
  Which quality YouTube is really streaming, and a heads-up when it went back up.

  Only YouTube's own ⚙ → Quality can set it (setPlaybackQuality, the vq parameter and a smaller
  player do nothing any more — measured). YouTube remembers the choice for the next videos and
  visits, but in ITS storage inside the iframe: where the browser doesn't keep that (Safari, private
  tabs, "clear on exit") the next visit is back on Auto, which means 480p–720p and about six times
  the data of 144p — while you think your low quality is still set. So: show what's playing, and say
  so once when a video starts well above the low quality you were watching in.
*/

const HEIGHT = { tiny: 144, small: 240, medium: 360, large: 480, hd720: 720, hd1080: 1080, hd1440: 1440, hd2160: 2160, hd2880: 2880, highres: 4320 };
const KEY = 'calmplay-quality';
export const SETTLE_MS = 4000; // Auto starts low and climbs in the first seconds: look after that
const LOW = 360;               // up to here counts as "saving data"…
const HIGH = 480;              // …and from here on as not saving any more

/** 'hd720' → 720; null for 'unknown', 'auto' or nothing loaded. */
export const heightOf = (level) => HEIGHT[level] ?? null;

/** Was a low quality on, and is this one clearly above it? */
export const wentUp = (last, now) => !!last && !!now && last <= LOW && now >= HIGH;

/** The quality the last video played in, on this device (our own storage: it outlives the iframe's). */
export const qualityStore = {
  get() {
    try { return Number(localStorage.getItem(KEY)) || null; } catch { return null; }
  },
  set(height) {
    try { localStorage.setItem(KEY, String(height)); } catch { /* storage blocked: no heads-up then */ }
  },
};

/**
 * @param {{ ytRef: { current: any }, onWentUp: (last: number, now: number) => void, onLowered?: () => void }} opts
 * @returns {{ height: number|null, reset: () => void, started: () => void, changed: (level: string) => void }}
 *   reset: another video is loading · started: it began to play · changed: YouTube's quality event
 */
export function useStreamQuality({ ytRef, onWentUp, onLowered }) {
  const [height, setHeight] = useState(null);
  const timerRef = useRef(0);
  const settledRef = useRef(false);
  const callbacks = useRef({});
  callbacks.current = { onWentUp, onLowered };

  const reset = useCallback(() => {
    clearTimeout(timerRef.current);
    settledRef.current = false;
    setHeight(null);
  }, []);

  const started = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      settledRef.current = true;
      let now = null;
      try { now = heightOf(ytRef.current?.getPlaybackQuality?.()); } catch { /* not ready */ }
      if (!now) return;
      const last = qualityStore.get();
      qualityStore.set(now);
      setHeight(now);
      if (wentUp(last, now)) callbacks.current.onWentUp?.(last, now);
    }, SETTLE_MS);
  }, [ytRef]);

  const changed = useCallback((level) => {
    const now = heightOf(level);
    if (!now) return;
    setHeight(now);
    if (!settledRef.current) return; // still climbing: not the quality you're watching in yet
    qualityStore.set(now);
    if (now < HIGH) callbacks.current.onLowered?.(); // (Auto climbing on from 480p to 720p isn't)
  }, []);

  useEffect(() => () => clearTimeout(timerRef.current), []);
  return useMemo(() => ({ height, reset, started, changed }), [height, reset, started, changed]);
}
