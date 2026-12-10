import { useEffect, useRef } from 'react';

const SEEK_STEP = 10; // seconds for the lock screen / notification ⏪ ⏩ buttons

/**
 * Media Session: the phone's lock screen and notification, the laptop's media keys and the
 * browser's media hub show what is playing (title, channel, thumbnail) and control Calmplay —
 * play / pause, previous / next in the queue, seek.
 *
 * @param {{ current: object|null, status: string, actions: {
 *   play: () => void, pause: () => void, next: () => void, previous: () => void,
 *   seekBy: (s: number) => void, seekTo: (s: number) => void,
 *   position: () => { duration: number, position: number, rate: number } | null } }} args
 */
export function useMediaSession({ current, status, actions }) {
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  const supported = typeof navigator !== 'undefined' && 'mediaSession' in navigator;

  // Buttons: set once; they always call the latest actions.
  useEffect(() => {
    if (!supported) return undefined;
    const ms = navigator.mediaSession;
    const handlers = {
      play: () => actionsRef.current.play(),
      pause: () => actionsRef.current.pause(),
      stop: () => actionsRef.current.pause(),
      previoustrack: () => actionsRef.current.previous(),
      nexttrack: () => actionsRef.current.next(),
      seekbackward: (d) => actionsRef.current.seekBy(-(d?.seekOffset || SEEK_STEP)),
      seekforward: (d) => actionsRef.current.seekBy(d?.seekOffset || SEEK_STEP),
      seekto: (d) => actionsRef.current.seekTo(d?.seekTime),
    };
    const set = (action, fn) => { try { ms.setActionHandler(action, fn); } catch { /* not supported here */ } };
    Object.entries(handlers).forEach(([a, fn]) => set(a, fn));
    return () => Object.keys(handlers).forEach((a) => set(a, null));
  }, [supported]);

  // Title, channel and picture of the current video.
  useEffect(() => {
    if (!supported) return;
    const ms = navigator.mediaSession;
    if (!current || typeof window.MediaMetadata !== 'function') { ms.metadata = null; return; }
    const artwork = [{ src: `https://i.ytimg.com/vi/${current.id}/hqdefault.jpg`, sizes: '480x360', type: 'image/jpeg' }];
    if (current.thumbnailUrl && !artwork.some((a) => a.src === current.thumbnailUrl)) {
      artwork.unshift({ src: current.thumbnailUrl, sizes: '320x180', type: 'image/jpeg' });
    }
    try {
      ms.metadata = new window.MediaMetadata({
        title: current.unresolved ? 'YouTube video' : current.title || 'YouTube video',
        artist: current.channelTitle || '',
        album: 'Calmplay',
        artwork,
      });
    } catch { /* bad metadata: leave the old one */ }
  }, [supported, current]);

  // Playing / paused, and where in the video (for the lock-screen scrubber).
  useEffect(() => {
    if (!supported) return undefined;
    const ms = navigator.mediaSession;
    const active = status === 'playing' || status === 'buffering' || status === 'loading';
    ms.playbackState = !current ? 'none' : active ? 'playing' : 'paused';

    const updatePosition = () => {
      if (typeof ms.setPositionState !== 'function') return;
      const p = actionsRef.current.position();
      try {
        if (p && p.duration > 0 && p.position >= 0 && p.position <= p.duration) {
          ms.setPositionState({ duration: p.duration, position: p.position, playbackRate: p.rate || 1 });
        } else {
          ms.setPositionState(); // live stream / nothing loaded: no scrubber
        }
      } catch { /* inconsistent numbers for a moment: try again next tick */ }
    };
    updatePosition();
    if (status !== 'playing') return undefined;
    // The browser moves the scrubber on by itself; a check now and then keeps it honest.
    const id = setInterval(updatePosition, 10_000);
    return () => clearInterval(id);
  }, [supported, current, status]);
}
