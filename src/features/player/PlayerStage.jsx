import { useEffect, useRef, useState } from 'react';
import { usePlayer, isPlayingStatus } from '@/features/player/PlayerProvider';
import { MINI_PLAYER as M, VIDEO_MENU_HOLD_MS } from '@/config/app';
import { onVideoClick } from '@/features/player/videoClicks';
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
// Docked (phones): the video at the left of the bar, as tall as the bar.
const DOCK = 'relative aspect-video h-full w-auto shrink-0 overflow-hidden bg-[var(--player-bg)]';

/**
 * The video frame. The YouTube iframe replaces the inner host node. Normally nothing of ours is
 * positioned over a loaded player (the empty state only shows before the first video) — except
 * in cinema mode's film look (⚠ POLICY_REVIEW, config/app.js): a grade on the iframe and
 * vignette / grain / letterbox layers over it that never catch the mouse.
 * `mini` only swaps classes: this element (and the iframe inside it) is never remounted or moved.
 */
export default function PlayerStage({ mini = false, dock = false, animateSize = false }) {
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
      className={mini ? (dock ? DOCK : MINI) : `${BIG}${animateSize ? ' player-fit-anim' : ''}`}
    >
      <div className={current ? 'absolute inset-0' : 'invisible absolute inset-0'}>
        <div ref={hostRef} className="h-full w-full [&>iframe]:block [&>iframe]:h-full [&>iframe]:w-full" />
      </div>
      {cinema ? <CinemaFilmLook /> : null}
      {fullscreen && current ? <FullscreenProgress /> : null}
      {fullscreen && current && touchScreen() ? <FullscreenGrip stageRef={stageRef} /> : null}
      {!mini && current && touchScreen() ? <VideoSwipe stageRef={stageRef} fullscreen={fullscreen} /> : null}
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

const touchScreen = () => !!window.matchMedia?.('(pointer: coarse)').matches;

/**
 * Touch screens in full screen, like YouTube: swipe down from the middle of the top edge to leave
 * it (only the middle: YouTube's ⚙ and CC are in the corner). The picture follows the finger a
 * little; Back and YouTube's own button still work too.
 */
function FullscreenGrip({ stageRef }) {
  const g = useRef(null);
  const picture = () => stageRef.current?.firstElementChild;
  const move = (y, glide = false) => {
    const el = picture();
    if (!el) return;
    el.style.transition = glide ? 'transform .2s cubic-bezier(.2,.8,.2,1)' : 'none';
    el.style.transform = y ? `translateY(${y}px) scale(${1 - Math.min(0.08, y / 2000)})` : '';
  };
  const onDown = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    g.current = { id: e.pointerId, sy: e.clientY, t: performance.now() };
  };
  const onMove = (e) => {
    if (g.current?.id !== e.pointerId) return;
    move(Math.max(0, e.clientY - g.current.sy) * 0.5);
  };
  const onUp = (e) => {
    const d = g.current;
    if (d?.id !== e.pointerId) return;
    g.current = null;
    const y = e.clientY - d.sy;
    const speed = y / Math.max(1, performance.now() - d.t);
    move(0, true);
    if (e.type === 'pointerup' && (y > 60 || (y > 16 && speed > 0.6))) document.exitFullscreen?.().catch(() => {});
  };
  return (
    <div className="fs-grip" aria-hidden="true" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <span />
    </div>
  );
}

/**
 * Touch screens, on the video itself (like the YouTube app): swipe up = full screen, swipe down
 * in full screen = leave it. The video is YouTube's frame, so a finger on it never reaches us;
 * this see-through layer catches it instead — but only while the video plays and YouTube's own
 * controls have hidden (a while after the last touch on the video). Taps belong to YouTube: a tap
 * here moves the layer away at once, so the next tap shows YouTube's controls. It stays away while
 * YouTube's ⚙ menu may be open (videoClicks.js), and never covers the top edge, where ⚙ and CC are.
 */
function VideoSwipe({ stageRef, fullscreen }) {
  const { status, toggleFullscreen } = usePlayer();
  const playing = isPlayingStatus(status);
  const [armed, setArmed] = useState(false);
  const timer = useRef(0);
  const g = useRef(null);
  const restRef = useRef(() => {});

  // Every touch on the video (YouTube's frame takes focus: the window blurs) starts the wait again.
  useEffect(() => {
    const waitFor = (ms) => {
      setArmed(false);
      clearTimeout(timer.current);
      if (playing) timer.current = setTimeout(() => setArmed(true), ms);
    };
    const rest = () => waitFor(M.videoSwipeIdleMs);
    rest();
    window.addEventListener('blur', rest);
    const offVideoClick = onVideoClick(({ menu }) => { if (menu) waitFor(VIDEO_MENU_HOLD_MS); });
    restRef.current = rest;
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener('blur', rest);
      offVideoClick();
    };
  }, [playing]);

  const picture = () => stageRef.current?.firstElementChild;
  const follow = (y, glide = false) => {
    const el = picture();
    if (!el) return;
    el.style.transition = glide ? 'transform .2s cubic-bezier(.2,.8,.2,1)' : 'none';
    // Full screen: the picture follows a pull down; otherwise it lifts a little toward full screen.
    const t = fullscreen ? Math.max(0, y) * 0.5 : Math.min(0, y) * 0.25;
    el.style.transform = t ? `translateY(${t}px) scale(${fullscreen ? 1 - Math.min(0.08, t / 1000) : 1 + Math.min(0.04, -t / 600)})` : '';
    if (glide) setTimeout(() => { if (el.style.transition.startsWith('transform')) el.style.transition = ''; }, 240);
  };
  const onDown = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    g.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, t: performance.now(), moved: false };
  };
  const onMove = (e) => {
    const d = g.current;
    if (d?.id !== e.pointerId) return;
    const y = e.clientY - d.sy;
    if (!d.moved && Math.hypot(e.clientX - d.sx, y) > 10) d.moved = true;
    if (d.moved && Math.abs(y) >= Math.abs(e.clientX - d.sx)) follow(y);
  };
  const onUp = (e) => {
    const d = g.current;
    if (d?.id !== e.pointerId) return;
    g.current = null;
    const x = e.clientX - d.sx;
    const y = e.clientY - d.sy;
    const speed = y / Math.max(1, performance.now() - d.t);
    follow(0, true);
    if (e.type !== 'pointerup') return;
    if (!d.moved) { restRef.current(); return; } // a tap: out of the way, the next one is YouTube's
    if (Math.abs(x) > Math.abs(y)) return;
    const far = Math.abs(y) > M.videoSwipePx || Math.abs(speed) > M.swipeSpeed;
    if (!far) return;
    if (fullscreen && y > 0) document.exitFullscreen?.().catch(() => {});
    else if (!fullscreen && y < 0) toggleFullscreen();
  };
  if (!armed) return null;
  return (
    <div
      className="video-swipe"
      data-video-swipe
      aria-hidden="true"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    />
  );
}
