import { useCallback, useEffect, useRef } from 'react';
import { usePlayer, isPlayingStatus } from '@/features/player/PlayerProvider';

const STARTING = new Set(['loading', 'buffering', 'cued']);

/**
 * jump(seconds, video?) — play from that moment (a chapter, a note). Another video than the one
 * loaded starts there. While the video is still loading YouTube ignores a seek, so it's kept and
 * applied as soon as it plays.
 */
export function useJumpTo() {
  const { current, status, seekTo, togglePlay, playNow } = usePlayer();
  const pending = useRef(null);

  useEffect(() => {
    if (status !== 'playing' || pending.current == null) return;
    seekTo(pending.current);
    pending.current = null;
  }, [status, seekTo]);
  useEffect(() => { pending.current = null; }, [current?.id]);

  return useCallback((seconds, video) => {
    if (video && video.id !== current?.id) {
      playNow({ ...video, startSeconds: Math.max(0, Math.floor(seconds || 0)) });
      return;
    }
    if (STARTING.has(status)) pending.current = seconds;
    seekTo(seconds);
    if (!isPlayingStatus(status)) togglePlay();
  }, [current?.id, status, seekTo, togglePlay, playNow]);
}
