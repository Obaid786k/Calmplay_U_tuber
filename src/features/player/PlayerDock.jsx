import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import PlayerStage from '@/features/player/PlayerStage';
import { usePlayer, isPlayingStatus } from '@/features/player/PlayerProvider';
import { useUi } from '@/features/ui/UiProvider';
import { MINI_PLAYER as M } from '@/config/app';
import { DragIcon, PlayIcon, PauseIcon, FocusIcon, CloseIcon } from '@/components/icons';
import { usePlaybackClock } from '@/features/player/usePlaybackClock';

/*
  The one wrapper around <PlayerStage />. It is ALWAYS rendered at the same place in the tree and
  is never given display:none, and none of its ancestors is either — so the YouTube iframe is never
  remounted, moved or reloaded. Switching modes only changes this element's classes and style:

    big    — the normal player (main view)
    mini   — History / Settings page open and a video loaded: position: fixed, draggable
    parked — a page is open but there is nothing to show (no video, or the mini player was closed):
             still fixed (out of the page flow) but invisible and inert
*/

const BIG_CLASS = 'sticky top-0 z-10 -mx-3 flex justify-center bg-bg px-3 pb-1 sm:static sm:mx-0 sm:bg-transparent sm:px-0 sm:pb-0';
const GRIP_H = 24; // phones: the grip strip under the big video
const MINI_CLASS = 'fixed z-40 flex flex-col overflow-hidden rounded-[14px] border border-line-strong bg-panel shadow-float';
const DOCK_CLASS = 'mini-dock fixed z-40 flex flex-row items-center overflow-hidden rounded-[12px] border border-line-strong bg-panel shadow-float';
/** Width of the docked video (16:9, as tall as the bar inside its 1px border). */
const DOCK_VIDEO_W = Math.round(((M.dockHeight - 2) * 16) / 9);

function readSavedPos() {
  try {
    const p = JSON.parse(localStorage.getItem(M.storageKey));
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : null;
  } catch {
    return null;
  }
}
function savePos(p) {
  try { localStorage.setItem(M.storageKey, JSON.stringify(p)); } catch { /* storage blocked */ }
}

/** Outer size of the mini player (1px border, bar, then a 16:9 video). */
const touchScreen = () => !!window.matchMedia?.('(pointer: coarse)').matches;
/** The bar over the mini player's video: taller on touch screens, for finger-sized buttons. */
const barHeight = () => (touchScreen() ? M.barHeightTouch : M.barHeight);
/** A phone on its side: wider than the phone breakpoint, but short and touch — still a phone. */
const shortTouch = (vw, vh) => vh < 500 && vw > vh && touchScreen();

function miniSize(vw, vh) {
  const base = vw < M.phoneBreakpoint ? Math.round(vw * M.phoneWidthVw) : M.width;
  // Touch screens that are short (a phone on its side): at most ~45% of the height, so it never
  // covers half the screen. Desktop windows keep their size (the mouse can move it anywhere).
  const byHeight = touchScreen() ? Math.round(((vh * 0.45 - barHeight() - 2) * 16) / 9 + 2) : Infinity;
  const w = Math.max(160, Math.min(base, byHeight));
  return { w, h: Math.round(2 + barHeight() + ((w - 2) * 9) / 16) };
}

function defaultPos(size, vw, vh) {
  if (vw < M.phoneBreakpoint) {
    const nav = document.querySelector('[data-bottom-nav]');
    const navH = nav ? nav.getBoundingClientRect().height : 0;
    return { x: vw - size.w - M.edgeGap, y: vh - navH - M.phoneNavGap - size.h };
  }
  return { x: vw - size.w - M.margin, y: vh - size.h - M.margin };
}

/** Phones: the docked bar's place — full width less the side gaps, just above the bottom bar. */
function dockPos(vw, vh) {
  const nav = document.querySelector('[data-bottom-nav]');
  const navH = nav ? nav.getBoundingClientRect().height : 0;
  return { x: M.dockGap, y: Math.round(vh - navH - M.dockGap - M.dockHeight) };
}

function clampPos(p, size, vw, vh) {
  const g = M.edgeGap;
  return {
    x: Math.round(Math.min(Math.max(g, p.x), Math.max(g, vw - size.w - g))),
    y: Math.round(Math.min(Math.max(g, p.y), Math.max(g, vh - size.h - g))),
  };
}

function motionReduced() {
  if (document.documentElement.dataset.motion === 'reduce') return true;
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

/** Px per ms over the last few moves (a flick), not over the whole drag. */
function flickSpeed(samples, y) {
  if (!samples.length) return 0;
  const [y0, t0] = samples[0];
  return (y - y0) / Math.max(1, performance.now() - t0);
}

/** Where the big player's video will be (phones), to grow the mini player towards it. */
function bigStageGuess(dock) {
  const main = dock?.parentElement;
  const header = document.querySelector('header');
  const cs = main ? getComputedStyle(main) : null;
  const padL = cs ? parseFloat(cs.paddingLeft) || 0 : 12;
  const padR = cs ? parseFloat(cs.paddingRight) || 0 : 12;
  const padT = cs ? parseFloat(cs.paddingTop) || 0 : 12;
  const width = (main ? main.clientWidth : window.innerWidth) - padL - padR;
  return { left: padL, top: Math.max(0, header ? header.getBoundingClientRect().bottom : 0) + padT, width };
}

/** What fades while the big player is pulled down: the rest of the player view. */
function fadeTargets(dock) {
  const out = [];
  for (const n of dock.parentElement?.children ?? []) {
    if (n === dock) continue;
    if (getComputedStyle(n).display === 'contents') out.push(...n.children); else out.push(n);
  }
  return out;
}

/** @param {{ onMiniRect?: (rect: {left:number,top:number,width:number,height:number}|null) => void }} props */
export default function PlayerDock({ onMiniRect }) {
  const { current, status, stageRef, pause, toggleFullscreen } = usePlayer();
  const { mainView, miniHidden, showMini, hideMini, openPlayer: closePage, minimizePlayer, focusMode, onBeforeMainViewChange } = useUi();

  const loaded = !!current && status !== 'idle' && status !== 'error';
  const mode = mainView === 'player' ? 'big' : loaded && !miniHidden ? 'mini' : 'parked';

  const wrapRef = useRef(null);

  // ---------- size & position ----------
  const [viewport, setViewport] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  // Phones: docked above the bottom bar (fixed place, full width); elsewhere a floating card.
  const docked = viewport.w < M.phoneBreakpoint;
  const size = docked ? { w: viewport.w - 2 * M.dockGap, h: M.dockHeight } : miniSize(viewport.w, viewport.h);
  const phone = docked || shortTouch(viewport.w, viewport.h);
  const [savedPos, setSavedPos] = useState(readSavedPos);
  const [dragPos, setDragPos] = useState(null);
  // Re-clamped on every render, so a resize (or a smaller phone) can never push it off screen.
  const pos = docked
    ? dockPos(viewport.w, viewport.h)
    : dragPos ?? clampPos(savedPos ?? defaultPos(size, viewport.w, viewport.h), size, viewport.w, viewport.h);
  /** Where the video sits inside the mini player at `p` (to grow / shrink toward it). */
  const miniVideoRect = (p) => (docked
    ? { left: p.x + 1, top: p.y + 1, width: DOCK_VIDEO_W }
    : { left: p.x + 1, top: p.y + 1 + barHeight(), width: size.w - 2 });

  // ---------- drag by the bar (mouse + touch) ----------
  // Desktop: the bar moves the mini player anywhere. Phones, like YouTube: tap it (or the video)
  // for the big player; pull it up and it grows into the big player under the finger; pull it
  // down to close it; a sideways drag still moves it.
  const drag = useRef(null);
  const livePos = useRef(null);
  const [dragging, setDragging] = useState(false);

  // While a finger moves the player, its look is set straight on the element (no React render per
  // frame) — that's what keeps it smooth. `gesture` remembers what to undo.
  const gesture = useRef(null);
  const styleGesture = ({ origin, tx = 0, ty = 0, s = 1, opacity = 1, fade = null }) => {
    const el = wrapRef.current;
    if (!el) return;
    if (!gesture.current) gesture.current = { faded: [] };
    el.style.transition = 'none';
    el.style.transformOrigin = origin ?? '';
    el.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
    el.style.opacity = opacity === 1 ? '' : String(opacity);
    if (fade) {
      const g = gesture.current;
      if (!g.faded.length) g.faded = fadeTargets(el);
      g.faded.forEach((n) => { n.style.transition = 'none'; n.style.opacity = String(fade.content); });
      if (fade.bar != null) { const bar = el.querySelector('[data-mini-bar], [data-player-grip]'); if (bar) bar.style.opacity = String(fade.bar); }
    }
  };
  /** Back to normal: at once (a mode change animates on from where it is) or gliding back. */
  const clearGesture = ({ glide = false } = {}) => {
    const el = wrapRef.current;
    const g = gesture.current;
    gesture.current = null;
    if (!el || !g) return;
    const ms = glide && !motionReduced() ? 220 : 0;
    const t = ms ? `transform ${ms}ms cubic-bezier(.2,.8,.2,1), opacity ${ms}ms ease-out` : 'none';
    el.style.transition = t;
    el.style.transform = '';
    el.style.opacity = '';
    g.faded.forEach((n) => { n.style.transition = ms ? `opacity ${ms}ms ease-out` : ''; n.style.opacity = ''; });
    const bar = el.querySelector('[data-mini-bar], [data-player-grip]');
    if (bar) bar.style.opacity = '';
    const done = () => { el.style.transition = ''; el.style.transformOrigin = ''; el.style.zIndex = ''; g.faded.forEach((n) => { n.style.transition = ''; }); };
    if (ms) setTimeout(done, ms + 30); else done();
  };

  /** Swiped down: slide away, then pause and hide (it comes back when something plays). */
  const dismiss = (from = 0) => {
    const el = wrapRef.current;
    clearGesture();
    const done = () => { pause(); hideMini(); };
    if (!el || typeof el.animate !== 'function' || motionReduced()) { done(); return; }
    const a = el.animate(
      [{ transform: `translateY(${from}px)`, opacity: Math.max(0.2, 1 - from / 240) }, { transform: `translateY(${from + 140}px)`, opacity: 0 }],
      { duration: 180, easing: 'ease-in', fill: 'forwards' },
    );
    a.onfinish = () => { done(); requestAnimationFrame(() => a.cancel()); };
  };

  const setIframeHitTest = (on) => {
    const iframe = stageRef.current?.querySelector('iframe');
    if (iframe) iframe.style.pointerEvents = on ? '' : 'none';
  };

  /**
   * Where the stage has to go, as a transform of the dock: origin at the stage's corner, then
   * translate + scale so the stage lands on `to` ({ left, top, width }).
   */
  const mapping = (to) => {
    const el = wrapRef.current;
    const stage = stageRef.current;
    const W = el.getBoundingClientRect();
    const S = stage.getBoundingClientRect();
    return { origin: `${S.left - W.left}px ${S.top - W.top}px`, tx: to.left - S.left, ty: to.top - S.top, s: S.width ? to.width / S.width : 1 };
  };
  const at = (m, p) => ({ origin: m.origin, tx: m.tx * p, ty: m.ty * p, s: 1 + (m.s - 1) * p });

  const onPointerDown = (e) => {
    if (e.target.closest('button')) return;          // buttons in the bar still click
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, t: performance.now(), dx: e.clientX - pos.x, dy: e.clientY - pos.y, axis: phone ? null : 'free', last: [] };
    livePos.current = pos;
    if (!phone) {
      setIframeHitTest(false);                        // the iframe would swallow pointer moves
      setDragging(true);
    }
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const my = e.clientY - d.sy;
    if (!d.axis) {
      // Phones: the first 8px decide — mostly up / down follows the finger, sideways moves it.
      if (Math.hypot(e.clientX - d.sx, my) < 8) return;
      // Docked: up / down only (it has a fixed place, like YouTube's) — sideways is ignored.
      d.axis = Math.abs(my) > Math.abs(e.clientX - d.sx) ? 'y' : docked ? 'none' : 'free';
      setIframeHitTest(false);
      setDragging(true);
      if (d.axis === 'y') {
        d.up = mapping(bigStageGuess(wrapRef.current));
        d.upDist = Math.max(40, -d.up.ty);
      }
    }
    if (d.axis === 'none') return;
    if (d.axis === 'y') {
      const y = e.clientY - d.sy;
      d.last.push([y, performance.now()]);
      if (d.last.length > 5) d.last.shift();
      if (y < 0) {
        const p = Math.min(1, -y / d.upDist);           // grows towards the big player
        styleGesture({ ...at(d.up, p), fade: { content: 1, bar: Math.max(0, 1 - p * 2) } });
      } else {
        styleGesture({ ty: y, opacity: Math.max(0.35, 1 - y / 240) }); // slides away
      }
      return;
    }
    const next = clampPos({ x: e.clientX - d.dx, y: e.clientY - d.dy }, size, window.innerWidth, window.innerHeight);
    livePos.current = next;
    setDragPos(next);
  };
  const endDrag = (e) => {
    const d = drag.current;
    if (!d || (e && d.id !== e.pointerId)) return;
    drag.current = null;
    if (!d.axis) {                                    // a tap (phones): the big player
      if (e?.type === 'pointerup') closePage();
      return;
    }
    setIframeHitTest(true);
    setDragging(false);
    if (d.axis === 'none') return;
    if (d.axis === 'y') {
      const y = e ? e.clientY - d.sy : 0;
      const speed = flickSpeed(d.last, y);
      if (e?.type !== 'pointerup') { clearGesture({ glide: true }); return; }
      if (y < 0 && (-y / d.upDist > 0.3 || speed < -M.swipeSpeed)) closePage(); // grows on from here (FLIP)
      else if (y > M.swipePx || speed > M.swipeSpeed) dismiss(Math.max(0, y));
      else clearGesture({ glide: true });
      return;
    }
    if (livePos.current) {
      setSavedPos(livePos.current);
      savePos(livePos.current);
    }
    setDragPos(null);
  };

  // ---------- phones: the big player's grip (under the video) ----------
  // The video itself belongs to YouTube (its frame takes every touch), so the finger grabs the
  // thin grip right under it: pull down → the player shrinks into the mini player under the
  // finger and the last page shows; swipe up → full screen, like YouTube.
  const grip = useRef(null);
  const onGripDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    grip.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, on: false, last: [] };
  };
  const onGripMove = (e) => {
    const g = grip.current;
    if (!g || g.id !== e.pointerId) return;
    if (!g.on) {
      const dy = e.clientY - g.sy;
      if (Math.abs(dy) < 6 || Math.abs(dy) < Math.abs(e.clientX - g.sx)) return;
      g.on = true;
      setIframeHitTest(false);
      const vw = window.innerWidth;
      const miniPos = docked ? dockPos(vw, window.innerHeight) : clampPos(savedPos ?? defaultPos(size, vw, window.innerHeight), size, vw, window.innerHeight);
      g.down = mapping(miniVideoRect(miniPos));
      g.downDist = Math.max(60, g.down.ty);
      wrapRef.current.style.zIndex = '41'; // over the page and the bottom bar while it travels
    }
    const y = e.clientY - g.sy;
    g.last.push([y, performance.now()]);
    if (g.last.length > 5) g.last.shift();
    if (y >= 0) {
      const p = Math.min(1, y / g.downDist);
      styleGesture({ ...at(g.down, p), fade: { content: 1 - p * 0.85, bar: 1 - p } });
    } else {
      // Up: a little lift and growth that says "full screen" — it opens when you let go.
      const p = Math.min(1, -y / (M.swipePx * 2));
      styleGesture({ ty: y * 0.3, s: 1 + p * 0.04, fade: { content: 1 - p * 0.3, bar: 1 - p } });
    }
  };
  const onGripUp = (e) => {
    const g = grip.current;
    if (!g || g.id !== e.pointerId) return;
    grip.current = null;
    setIframeHitTest(true);
    if (!g.on) return;
    const y = e.clientY - g.sy;
    const speed = flickSpeed(g.last, y);
    if (e.type !== 'pointerup') { clearGesture({ glide: true }); return; }
    if (y > 0 && (y / g.downDist > 0.3 || speed > M.swipeSpeed)) { minimizePlayer(); return; } // shrinks on from here (FLIP)
    clearGesture({ glide: true });
    if (y < 0 && (-y > M.swipePx || speed < -M.swipeSpeed)) toggleFullscreen();
  };

  // ---------- the mini player comes back when playback (re)starts ----------
  const prevStatus = useRef(status);
  useEffect(() => {
    if (miniHidden && status === 'playing' && prevStatus.current !== 'playing') showMini();
    prevStatus.current = status;
  }, [status, miniHidden, showMini]);

  // ---------- tell the app where the mini player is (toasts move above it) ----------
  const reportX = mode === 'mini' && !dragging ? pos.x : null;
  const reportY = mode === 'mini' && !dragging ? pos.y : null;
  useEffect(() => {
    if (!onMiniRect || dragging) return;
    onMiniRect(reportX == null ? null : { left: reportX, top: reportY, width: size.w, height: size.h });
  }, [onMiniRect, dragging, reportX, reportY, size.w, size.h]);

  // ---------- FLIP between big and mini ----------
  // Measured synchronously before the main view changes (the DOM still shows the old layout).
  const fromRect = useRef(null);
  useEffect(() => onBeforeMainViewChange(() => {
    const stage = stageRef.current;
    fromRect.current = stage ? stage.getBoundingClientRect() : null; // where a finger left it, too
    clearGesture();
  }), [onBeforeMainViewChange, stageRef]); // eslint-disable-line react-hooks/exhaustive-deps

  const prevMode = useRef(mode);
  useLayoutEffect(() => {
    const prev = prevMode.current;
    prevMode.current = mode;
    const from = fromRect.current;
    fromRect.current = null;
    const el = wrapRef.current;
    const stage = stageRef.current;
    if (prev === mode || !el || !stage || typeof el.animate !== 'function' || motionReduced()) return;

    if (from && from.width && ((prev === 'big' && mode === 'mini') || (prev === 'mini' && mode === 'big'))) {
      // Map the new video rect onto the old one with a transform on the wrapper, then let it go.
      const tw = el.getBoundingClientRect();
      const ts = stage.getBoundingClientRect();
      if (!ts.width) return;
      const s = from.width / ts.width;
      const dx = from.left - tw.left - s * (ts.left - tw.left);
      const dy = from.top - tw.top - s * (ts.top - tw.top);
      el.animate(
        [
          { transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${s}, ${s})` },
          { transformOrigin: '0 0', transform: 'none' },
        ],
        { duration: M.flipMs, easing: 'cubic-bezier(.2,.8,.2,1)' },
      );
    } else if (prev === 'parked' && mode === 'mini') {
      // A video started (or came back) while a page is open: a small, calm entrance.
      el.animate([{ opacity: 0, transform: 'translateY(8px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'ease-out' });
    }
  }, [mode, stageRef]);

  // The big player eases to a new size (cinema mode, panel hidden, window resized). The width
  // transition is switched on only once the big player has settled, so coming back from mini
  // mode is left to the FLIP animation instead of also animating from 360px.
  const [sizeAnim, setSizeAnim] = useState(mode === 'big');
  useEffect(() => {
    if (mode !== 'big') { setSizeAnim(false); return undefined; }
    const t = setTimeout(() => setSizeAnim(true), M.flipMs + 40);
    return () => clearTimeout(t);
  }, [mode]);

  const floating = mode !== 'big';
  const pointer = { onPointerDown, onPointerMove, onPointerUp: endDrag, onPointerCancel: endDrag };
  const showGrip = mode === 'big' && phone && loaded && !focusMode;
  return (
    <div
      ref={wrapRef}
      data-player-slot
      data-mode={mode}
      role={mode === 'mini' ? 'region' : undefined}
      aria-label={mode === 'mini' ? 'Mini player' : undefined}
      aria-hidden={mode === 'parked' || undefined}
      inert={mode === 'parked' || undefined}
      data-dock={floating && docked ? '' : undefined}
      className={floating ? `${docked ? DOCK_CLASS : MINI_CLASS}${mode === 'parked' ? ' invisible pointer-events-none' : ''}` : BIG_CLASS}
      style={floating ? { left: pos.x, top: pos.y, width: size.w, height: docked ? size.h : undefined } : showGrip ? { paddingBottom: GRIP_H } : undefined}
    >
      {mode === 'mini' && !docked ? <MiniBar dragging={dragging} phone={phone} {...pointer} /> : null}
      <PlayerStage mini={floating} dock={floating && docked} animateSize={mode === 'big' && sizeAnim} />
      {mode === 'mini' && docked ? <MiniDock {...pointer} /> : null}
      {showGrip ? (
        <div
          data-player-grip
          className="player-grip"
          aria-hidden="true"
          title="Pull down for the mini player, swipe up for full screen"
          onPointerDown={onGripDown}
          onPointerMove={onGripMove}
          onPointerUp={onGripUp}
          onPointerCancel={onGripUp}
        >
          <span />
        </div>
      ) : null}
      {/* Phones: the small video is one big touch target (tap / swipe), like YouTube's mini player. */}
      {mode === 'mini' && phone ? (
        <div
          data-mini-touch
          aria-hidden="true"
          className={docked ? 'absolute inset-y-0 left-0 touch-none' : 'absolute inset-x-0 bottom-0 touch-none'}
          style={docked ? { width: DOCK_VIDEO_W } : { top: barHeight() + 1 }}
          {...pointer}
        />
      ) : null}
    </div>
  );
}

/**
 * A thin bar above the video: drag handle, title, play/pause, expand, close. Never over the video.
 * Phones: tap = big player, swipe up = big player, swipe down = close.
 */
function MiniBar({ dragging, phone, ...pointer }) {
  const { current, status, togglePlay, pause } = usePlayer();
  const { openPlayer: closePage, hideMini } = useUi();
  const playing = isPlayingStatus(status);
  const title = current?.unresolved ? 'YouTube video' : current?.title ?? '';

  const close = useCallback(() => { pause(); hideMini(); }, [pause, hideMini]);

  return (
    <div
      data-mini-bar
      {...pointer}
      style={{ height: barHeight() }}
      className={`flex shrink-0 touch-none select-none items-center gap-1 border-b border-line pl-2 pr-1 ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
    >
      <span className="flex shrink-0 text-ink-muted"><DragIcon size={14} /></span>
      <span className="min-w-0 flex-1 truncate text-xs font-semibold text-ink" title={phone ? `${title} — tap for the big player, swipe down to close` : title}>{title}</span>
      <button type="button" className="ib ib-ghost ib-sm" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'} title={`${playing ? 'Pause' : 'Play'}  K`}>
        {playing ? <PauseIcon size={15} /> : <PlayIcon size={15} />}
      </button>
      <button type="button" className="ib ib-ghost ib-sm" onClick={closePage} aria-label="Expand player" title="Open the player">
        <FocusIcon size={15} />
      </button>
      <button type="button" className="ib ib-ghost ib-sm" onClick={close} aria-label="Close mini player" title="Close">
        <CloseIcon size={14} strokeWidth={2} />
      </button>
    </div>
  );
}

/**
 * Phones: the docked mini player's right side — title + channel, play/pause, close, and a thin
 * progress line along the bottom. A tap anywhere but the buttons opens the big player; swipe up
 * grows it into the big player, swipe down closes it (the handlers come from PlayerDock).
 */
function MiniDock(pointer) {
  const { current, status, togglePlay, pause } = usePlayer();
  const { openPlayer: closePage, hideMini } = useUi();
  const playing = isPlayingStatus(status);
  const title = current?.unresolved ? 'YouTube video' : current?.title ?? '';
  const channel = current?.unresolved ? '' : current?.channelTitle ?? '';
  const close = useCallback(() => { pause(); hideMini(); }, [pause, hideMini]);
  return (
    <div data-mini-dock className="flex h-full min-w-0 flex-1 touch-none select-none items-center gap-0.5 pl-3 pr-1" {...pointer}>
      <div
        className="min-w-0 flex-1"
        role="button"
        tabIndex={0}
        aria-label={`Open the player: ${title}`}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); closePage(); } }}
      >
        <div className="truncate text-[13px] font-semibold leading-5 text-ink">{title}</div>
        {channel ? <div className="truncate text-xs leading-4 text-ink-muted">{channel}</div> : null}
      </div>
      <button type="button" className="ib ib-ghost" style={{ '--size': '40px' }} onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play'}>
        {playing ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
      </button>
      <button type="button" className="ib ib-ghost" style={{ '--size': '40px' }} onClick={close} aria-label="Close mini player" title="Close">
        <CloseIcon size={18} strokeWidth={2} />
      </button>
      <DockProgress />
    </div>
  );
}

/** A 2px line along the docked bar's bottom edge: how far the video is (like YouTube's). */
function DockProgress() {
  const times = usePlaybackClock(true, 1000);
  const fraction = times?.duration > 0 ? Math.min(1, Math.max(0, times.position / times.duration)) : null;
  if (fraction == null) return null;
  return (
    <div className="dock-progress" aria-hidden="true">
      <div style={{ transform: `scaleX(${fraction})` }} />
    </div>
  );
}
