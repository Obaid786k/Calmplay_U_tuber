import { useEffect, useState } from 'react';
import { usePlayer } from '@/features/player/PlayerProvider';
import { usePlaybackClock } from '@/features/player/usePlaybackClock';
import { WaveIcon } from '@/components/icons';
import { useUi } from '@/features/ui/UiProvider';
import { useSetting } from '@/features/settings/settingsRepo';
import { CinemaFilmLook } from '@/features/player/Cinema';
import { POLICY_SAFE } from '@/config/app';
import { useOsd } from '@/features/player/osd';

// Big: .player-fit (index.css) sizes it to the real space of the middle column; everything under
// the player uses the same class so the edges line up.
const BIG = 'player-fit relative aspect-video overflow-hidden rounded-[14px] border border-[var(--player-line)] bg-[var(--player-bg)] shadow-player';
// Mini: the dock around it draws the frame (border, radius, shadow), so the stage is just the video.
const MINI = 'relative aspect-video w-full shrink-0 overflow-hidden bg-[var(--player-bg)]';

/**
 * The video frame. The YouTube iframe replaces the inner host node. Normally nothing of ours is
 * positioned over a loaded player (the empty state only shows before the first video) — except
 * in cinema mode's film look (⚠ POLICY_REVIEW, config/app.js): a grade on the iframe and
 * vignette / grain / letterbox layers over it that never catch the mouse.
 * `mini` only swaps classes: this element (and the iframe inside it) is never remounted or moved.
 */
export default function PlayerStage({ mini = false, animateSize = false }) {
  const { hostRef, stageRef, current } = usePlayer();
  const { focusMode } = useUi();
  const [film] = useSetting('cinemaFilmLook');
  const fullscreen = useIsFullscreen(stageRef);
  const cinema = focusMode && !mini && !!current && !POLICY_SAFE;
  return (
    <div
      ref={stageRef}
      data-no-tip
      data-stage
      // Focus comes back here after a click inside the video, so the app's shortcuts keep working.
      tabIndex={-1}
      data-film={cinema && film ? '' : undefined}
      className={mini ? MINI : `${BIG}${animateSize ? ' player-fit-anim' : ''}`}
    >
      <div className={current ? 'absolute inset-0' : 'invisible absolute inset-0'}>
        <div ref={hostRef} className="h-full w-full [&>iframe]:block [&>iframe]:h-full [&>iframe]:w-full" />
      </div>
      {cinema ? <CinemaFilmLook /> : null}
      {fullscreen && current ? <FullscreenProgress /> : null}
      {current ? <PlayerOsd mini={mini} /> : null}
      {!current ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft text-primary-soft-ink"><WaveIcon size={28} /></span>
          <div className="text-lg font-bold text-[var(--player-ink)]">Paste a link or search to begin</div>
          <div className="max-w-md text-[13px] text-[var(--player-ink-muted)]">
            Press <kbd>L</kbd> to paste a YouTube link, or <kbd>/</kbd> to search. Links you add while something plays join your queue.
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Speed / volume / mute feedback over the picture (see osd.js): a small pill at the top centre,
 * inside the player frame so full screen and cinema mode show it too.
 */
function PlayerOsd({ mini }) {
  const { text, on } = useOsd();
  if (!text) return null;
  return (
    <div className="player-osd" data-on={on ? '' : undefined} data-mini={mini ? '' : undefined} role="status" aria-hidden={on ? undefined : 'true'}>
      {text}
    </div>
  );
}

/** Whether this element is the full-screen one right now (F, or the browser's own controls). */
function useIsFullscreen(ref) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const update = () => setOn(!!ref.current && document.fullscreenElement === ref.current);
    update();
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, [ref]);
  return on;
}

/**
 * Full screen only: a hairline along the bottom edge showing how far the video is — a quiet hint
 * that never covers the picture or catches the mouse (YouTube's own bar still appears on hover).
 */
function FullscreenProgress() {
  const times = usePlaybackClock(true, 500);
  const fraction = times?.duration > 0 ? Math.min(1, Math.max(0, times.position / times.duration)) : null;
  if (fraction == null) return null;
  return (
    <div className="fs-progress" aria-hidden="true">
      <div className="fs-progress-fill" style={{ transform: `scaleX(${fraction})` }} />
    </div>
  );
}
