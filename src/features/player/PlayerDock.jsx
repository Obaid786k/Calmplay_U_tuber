import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import PlayerStage from '@/features/player/PlayerStage';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useUi } from '@/features/ui/UiProvider';
import { MINI_PLAYER as M } from '@/config/app';
import { DragIcon, PlayIcon, PauseIcon, FocusIcon, CloseIcon } from '@/components/icons';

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
const MINI_CLASS = 'fixed z-40 flex flex-col overflow-hidden rounded-[14px] border border-line-strong bg-panel shadow-float';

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
function miniSize(vw) {
  const w = vw < M.phoneBreakpoint ? Math.round(vw * M.phoneWidthVw) : M.width;
  return { w, h: Math.round(2 + M.barHeight + ((w - 2) * 9) / 16) };
}

function defaultPos(size, vw, vh) {
  if (vw < M.phoneBreakpoint) {
    const nav = document.querySelector('[data-bottom-nav]');
    const navH = nav ? nav.getBoundingClientRect().height : 0;
    return { x: vw - size.w - M.edgeGap, y: vh - navH - M.phoneNavGap - size.h };
  }
  return { x: vw - size.w - M.margin, y: vh - size.h - M.margin };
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

/** @param {{ onMiniRect?: (rect: {left:number,top:number,width:number,height:number}|null) => void }} props */
export default function PlayerDock({ onMiniRect }) {
  const { current, status, stageRef } = usePlayer();
  const { mainView, miniHidden, showMini, onBeforeMainViewChange } = useUi();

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
  const size = miniSize(viewport.w);
  const [savedPos, setSavedPos] = useState(readSavedPos);
  const [dragPos, setDragPos] = useState(null);
  // Re-clamped on every render, so a resize (or a smaller phone) can never push it off screen.
  const pos = dragPos ?? clampPos(savedPos ?? defaultPos(size, viewport.w, viewport.h), size, viewport.w, viewport.h);

  // ---------- drag by the bar (mouse + touch) ----------
  const drag = useRef(null);
  const livePos = useRef(null);
  const [dragging, setDragging] = useState(false);

  const setIframeHitTest = (on) => {
    const iframe = stageRef.current?.querySelector('iframe');
    if (iframe) iframe.style.pointerEvents = on ? '' : 'none';
  };

  const onPointerDown = (e) => {
    if (e.target.closest('button')) return;          // buttons in the bar still click
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { id: e.pointerId, dx: e.clientX - pos.x, dy: e.clientY - pos.y };
    livePos.current = pos;
    setIframeHitTest(false);                          // the iframe would swallow pointer moves
    setDragging(true);
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const next = clampPos({ x: e.clientX - d.dx, y: e.clientY - d.dy }, size, window.innerWidth, window.innerHeight);
    livePos.current = next;
    setDragPos(next);
  };
  const endDrag = (e) => {
    const d = drag.current;
    if (!d || (e && d.id !== e.pointerId)) return;
    drag.current = null;
    setIframeHitTest(true);
    setDragging(false);
    if (livePos.current) {
      setSavedPos(livePos.current);
      savePos(livePos.current);
    }
    setDragPos(null);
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
    fromRect.current = stage ? stage.getBoundingClientRect() : null;
  }), [onBeforeMainViewChange, stageRef]);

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

  // The big player eases to a new size (focus mode, panel hidden, window resized). The width
  // transition is switched on only once the big player has settled, so coming back from mini
  // mode is left to the FLIP animation instead of also animating from 360px.
  const [sizeAnim, setSizeAnim] = useState(mode === 'big');
  useEffect(() => {
    if (mode !== 'big') { setSizeAnim(false); return undefined; }
    const t = setTimeout(() => setSizeAnim(true), M.flipMs + 40);
    return () => clearTimeout(t);
  }, [mode]);

  const floating = mode !== 'big';
  return (
    <div
      ref={wrapRef}
      data-player-slot
      data-mode={mode}
      role={mode === 'mini' ? 'region' : undefined}
      aria-label={mode === 'mini' ? 'Mini player' : undefined}
      aria-hidden={mode === 'parked' || undefined}
      inert={mode === 'parked' || undefined}
      className={floating ? `${MINI_CLASS}${mode === 'parked' ? ' invisible pointer-events-none' : ''}` : BIG_CLASS}
      style={floating ? { left: pos.x, top: pos.y, width: size.w } : undefined}
    >
      {mode === 'mini' ? (
        <MiniBar dragging={dragging} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag} />
      ) : null}
      <PlayerStage mini={floating} animateSize={mode === 'big' && sizeAnim} />
    </div>
  );
}

/** 36px bar above the video: drag handle, title, play/pause, expand, close. Never over the video. */
function MiniBar({ dragging, ...pointer }) {
  const { current, status, togglePlay, pause } = usePlayer();
  const { closePage, hideMini } = useUi();
  const playing = status === 'playing';
  const title = current?.unresolved ? 'YouTube video' : current?.title ?? '';

  const close = useCallback(() => { pause(); hideMini(); }, [pause, hideMini]);

  return (
    <div
      data-mini-bar
      {...pointer}
      className={`flex h-9 shrink-0 touch-none select-none items-center gap-1 border-b border-line pl-2 pr-1 ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
    >
      <span className="flex shrink-0 text-ink-muted"><DragIcon size={14} /></span>
      <span className="min-w-0 flex-1 truncate text-xs font-semibold text-ink" title={title}>{title}</span>
      <button type="button" className="ib ib-ghost ib-sm" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'} title={`${playing ? 'Pause' : 'Play'}  K`}>
        {playing ? <PauseIcon size={15} /> : <PlayIcon size={15} />}
      </button>
      <button type="button" className="ib ib-ghost ib-sm" onClick={closePage} aria-label="Expand player" title="Back to player  Esc">
        <FocusIcon size={15} />
      </button>
      <button type="button" className="ib ib-ghost ib-sm" onClick={close} aria-label="Close mini player" title="Close">
        <CloseIcon size={14} strokeWidth={2} />
      </button>
    </div>
  );
}
