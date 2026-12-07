import { usePlayer } from '@/features/player/PlayerProvider';
import { WaveIcon } from '@/components/icons';

// Big: .player-fit (index.css) sizes it to the real space of the middle column; everything under
// the player uses the same class so the edges line up.
const BIG = 'player-fit relative aspect-video overflow-hidden rounded-[14px] border border-[var(--player-line)] bg-[var(--player-bg)] shadow-player';
// Mini: the dock around it draws the frame (border, radius, shadow), so the stage is just the video.
const MINI = 'relative aspect-video w-full shrink-0 overflow-hidden bg-[var(--player-bg)]';

/**
 * The video frame. The YouTube iframe replaces the inner host node; nothing of ours is ever
 * positioned over a loaded player — the empty state only shows before the first video.
 * `mini` only swaps classes: this element (and the iframe inside it) is never remounted or moved.
 */
export default function PlayerStage({ mini = false, animateSize = false }) {
  const { hostRef, stageRef, current } = usePlayer();
  return (
    <div
      ref={stageRef}
      data-no-tip
      data-stage
      // Focus comes back here after a click inside the video, so the app's shortcuts keep working.
      tabIndex={-1}
      className={mini ? MINI : `${BIG}${animateSize ? ' player-fit-anim' : ''}`}
    >
      <div className={current ? 'absolute inset-0' : 'invisible absolute inset-0'}>
        <div ref={hostRef} className="h-full w-full [&>iframe]:block [&>iframe]:h-full [&>iframe]:w-full" />
      </div>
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
