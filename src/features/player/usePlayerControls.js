import { useMemo } from 'react';
import { notify } from '@/lib/notify';
import { flashOsd } from '@/features/player/osd';
import { watchUrl } from '@/lib/youtubeUrl';

// Playback speeds offered by Shift + arrow keys (YouTube's own steps).
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

// ---------- captions ----------
// The embedded player's "captions" module (not in YouTube's documented API, but it's what its
// own CC button uses; checked in Edge): loadModule shows them, unloadModule hides them, and
// setOption('captions', 'track', …) picks the language. Quality can NOT be set from outside any
// more — YouTube ignores setPlaybackQuality and picks it from the player size and the network.

/** The caption tracks of the loaded video ([] while the module is still loading / none). */
function captionTracks(yt) {
  try { return yt.getOption?.('captions', 'tracklist') || []; } catch { return []; }
}

/** Pick the track in the browser's language, else English, else the first one. */
function chooseTrack(yt) {
  const list = captionTracks(yt);
  if (!list.length) return false;
  const lang = (navigator.language || 'en').split('-')[0].toLowerCase();
  const track = list.find((t) => t.languageCode?.toLowerCase() === lang)
    ?? list.find((t) => t.languageCode?.toLowerCase().startsWith('en'))
    ?? list[0];
  try { yt.setOption('captions', 'track', { languageCode: track.languageCode }); } catch { /* not ready */ }
  return true;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Show captions. The track list arrives a moment after the module loads, so look again for a
 * little while. The very first time, YouTube can drop a track chosen while its module is still
 * starting (seen in Edge: nothing showed until C was pressed again), so choose it once more a
 * second later — if they're still wanted then. Resolves with whether this video has captions.
 * @param {() => boolean} [stillWanted]
 * @returns {Promise<boolean>}
 */
export async function showCaptions(yt, stillWanted = () => true) {
  if (!yt) return false;
  try { yt.loadModule?.('captions'); } catch { /* not ready */ }
  for (let i = 0; i < 8; i += 1) {
    if (chooseTrack(yt)) {
      wait(1200).then(() => { if (stillWanted()) chooseTrack(yt); });
      return true;
    }
    await wait(250);
  }
  return false;
}

export function hideCaptions(yt) {
  try { yt?.unloadModule?.('captions'); } catch { /* not ready */ }
}

/**
 * The small "remote control" actions on the one YouTube player (keys, buttons, media keys).
 * They only talk to the iframe — nothing here decides what plays next (that's PlayerProvider).
 *
 * @param {{ ytRef, readyRef, currentRef, stageRef, speedRef, mutedForAutoplayRef }} refs
 */
export function usePlayerControls({ ytRef, readyRef, currentRef, stageRef, speedRef, mutedForAutoplayRef }) {
  return useMemo(() => {
    /** The player, when it's ready and something is loaded. */
    const ready = () => (ytRef.current && readyRef.current && currentRef.current ? ytRef.current : null);
    const isLive = () => currentRef.current?.liveStatus === 'live';

    return {
      /** Copy a YouTube link to the current video (with the current time once past 5s). Button + "C". */
      async copyLink() {
        const c = currentRef.current;
        if (!c) return;
        const t = Math.floor(ytRef.current?.getCurrentTime?.() ?? 0);
        const url = watchUrl(c.id, t > 5 ? t : 0);
        try {
          await navigator.clipboard.writeText(url);
          notify.success('Link copied', { id: 'copied' });
        } catch {
          notify.warning("Couldn't copy the link", { detail: url, id: 'copied' });
        }
      },

      /** 0–9 keys: jump to 0%…90% of the video, like YouTube (not for live streams). */
      seekToFraction(fraction) {
        const yt = ready();
        if (!yt || isLive()) return;
        try {
          const d = yt.getDuration?.() || 0;
          if (d > 0) yt.seekTo(Math.min(d - 0.5, d * fraction), true);
        } catch { /* not ready */ }
      },

      /** Jump to an exact second (media keys / lock-screen scrubber). */
      seekTo(seconds) {
        const yt = ready();
        if (!yt || isLive() || !Number.isFinite(seconds)) return;
        try {
          const d = yt.getDuration?.() || 0;
          yt.seekTo(Math.max(0, d ? Math.min(d - 0.5, seconds) : seconds), true);
        } catch { /* not ready */ }
      },

      /** ← / →: some seconds back / forward (not in live streams). */
      seekBy(seconds) {
        const yt = ready();
        if (!yt || isLive()) return;
        try {
          const d = yt.getDuration?.() || 0;
          const t = (yt.getCurrentTime?.() || 0) + seconds;
          yt.seekTo(Math.max(0, d ? Math.min(d - 0.5, t) : t), true);
        } catch { /* not ready */ }
      },

      /** Shift + arrows: one speed step faster (+1) or slower (−1). Kept for the next videos too. */
      changeSpeed(step) {
        const yt = ready();
        if (!yt) return;
        let speeds = SPEEDS;
        try { const offered = yt.getAvailablePlaybackRates?.(); if (offered?.length) speeds = offered; } catch { /* default list */ }
        // Live streams (and a few videos) only play at normal speed: say so instead of pretending.
        if (speeds.length <= 1) { flashOsd('Normal speed only'); return; }
        let now = speedRef.current;
        try { now = yt.getPlaybackRate?.() ?? now; } catch { /* keep ours */ }
        const i = speeds.indexOf(now) >= 0 ? speeds.indexOf(now) : speeds.indexOf(1);
        const next = speeds[Math.min(speeds.length - 1, Math.max(0, i + step))];
        speedRef.current = next;
        try { yt.setPlaybackRate(next); } catch { /* not ready */ }
        flashOsd(next === 1 ? 'Speed 1× · normal' : `Speed ${next}×`);
      },

      /** ↑ / ↓: volume in steps of 5%. Up while muted turns the sound back on first. */
      changeVolume(step) {
        const yt = ready();
        if (!yt) return;
        mutedForAutoplayRef.current = false;
        try {
          let v = yt.getVolume?.() ?? 100;
          if (yt.isMuted?.()) {
            if (step < 0) { flashOsd('Muted'); return; }
            yt.unMute();
          }
          v = Math.max(0, Math.min(100, Math.round((v + step) / 5) * 5));
          yt.setVolume(v);
          if (v === 0) yt.mute();
          flashOsd(v === 0 ? 'Muted' : `Volume ${v}%`);
        } catch { /* not ready */ }
      },

      /** The sound as it is now: { volume 0–100, muted }, or null (not ready). */
      getSound() {
        const yt = ready();
        if (!yt) return null;
        try { return { volume: Math.round(yt.getVolume?.() ?? 100), muted: !!yt.isMuted?.() }; } catch { return null; }
      },

      /** A volume slider: 0 mutes, anything above turns the sound back on. No message (you see it). */
      setVolume(v) {
        const yt = ready();
        if (!yt) return;
        mutedForAutoplayRef.current = false;
        const volume = Math.max(0, Math.min(100, Math.round(v)));
        try {
          if (volume === 0) { yt.mute(); return; }
          if (yt.isMuted?.()) yt.unMute();
          yt.setVolume(volume);
        } catch { /* not ready */ }
      },

      /** M: sound off / on. */
      toggleMute() {
        const yt = ready();
        if (!yt) return;
        mutedForAutoplayRef.current = false;
        try {
          if (yt.isMuted?.()) { yt.unMute(); flashOsd(`Sound on · ${yt.getVolume?.() ?? 100}%`); }
          else { yt.mute(); flashOsd('Muted'); }
        } catch { /* not ready */ }
      },

      /** F: the video full screen (and back). Works from the big player and the mini player. */
      toggleFullscreen() {
        if (document.fullscreenElement) { document.exitFullscreen?.().catch(() => {}); return; }
        const stage = stageRef.current;
        if (!stage || !currentRef.current) return;
        // iPhone Safari has no full screen for page elements, only for the video inside YouTube's player.
        if (typeof stage.requestFullscreen !== 'function') {
          notify.info("Full screen isn't available here", { id: 'fullscreen', detail: "Use the full-screen button in the video's own controls." });
          return;
        }
        stage.requestFullscreen()
          .then(() => {
            // Phones: turn to landscape like YouTube (Android; ignored where it isn't allowed).
            // The browser undoes the lock when full screen ends.
            if (window.matchMedia?.('(pointer: coarse)').matches) screen.orientation?.lock?.('landscape').catch(() => {});
          })
          .catch(() => notify.warning("Couldn't go full screen", { id: 'fullscreen' }));
      },
    };
  }, [ytRef, readyRef, currentRef, stageRef, speedRef, mutedForAutoplayRef]);
}
