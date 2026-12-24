import { useEffect, useRef } from 'react';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useSetting } from '@/features/settings/settingsRepo';
import { useUi } from '@/features/ui/UiProvider';
import { POLICY_SAFE } from '@/config/app';
import { createGlowEngine } from '@/features/player/glowEngine';
import { CloseIcon } from '@/components/icons';
import Logo from '@/components/layout/Logo';

/*
 * Cinema mode (T) — the app becomes a dark theatre around the video:
 *   · CinemaBackdrop: black room; AMBIENT GLOW like YouTube's ambient mode / a TV's bias light —
 *     light spilling from the edges of the screen (measured to the player, so it follows it) and
 *     a faint wash on the whole room, in the film's colours. Made from YouTube's three stills of
 *     the video (about 25 / 50 / 75 %), blended smoothly as it plays (glowEngine.js). Then a
 *     vignette and an (optional) film grain. Playing: .85 · paused: .5 · finished: off.
 *   · CinemaFilmLook (inside the player frame, also in full screen): colour grade, vignette, grain
 *     and optional letterbox bars ON the picture.  ⚠ POLICY_REVIEW (config/app.js): YouTube's API
 *     policies don't allow overlays on / changes to the embedded player — kept for now, to be
 *     decided before release; POLICY_SAFE switches them all off.
 *   · The screen is nearly full screen: the same small space above and below, a little room left
 *     and right for the light (index.css "Cinema screen size").
 *   · CinemaTopBar: a top row in the room, never on the picture — the app's logo in the top-left
 *     corner, ✕ (or T / Esc) in the top-right corner. No title and no control bar of our own:
 *     YouTube's player controls and the keyboard shortcuts do that.
 * While it plays and the mouse rests, the logo, ✕ and the cursor fade away (useFocusChrome →
 * .chrome-fade); any movement brings them back.
 */

/**
 * Keeps an element exactly over the player's screen (in window coordinates): the glow is sized
 * from it. Follows resizes, the player easing to a new size, scrolling and the entrance animation.
 */
function useScreenRect(stageRef, on) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    const stage = stageRef.current;
    if (!on || !el || !stage) return undefined;
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = stage.getBoundingClientRect();
        if (!r.width) return;
        Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
        el.dataset.ready = '';
      });
    };
    update();
    const timers = [120, 450, 800].map((ms) => setTimeout(update, ms)); // after the screen's entrance
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(stage);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      ro?.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [stageRef, on]);
  return ref;
}

/** Playing → .85, paused / loading → .5, finished → off (CSS: .cinema-light[data-state]). */
const lightState = (status) => (status === 'ended' ? 'ended' : status === 'playing' || status === 'buffering' ? 'playing' : 'paused');

/**
 * The glow and the room's wash: two tiny canvases the glow engine paints (12 × 6), stretched and
 * blurred by CSS. The engine lives as long as cinema mode; a new video reloads its stills.
 */
function AmbientLight() {
  const { current, status, stageRef, getTimes } = usePlayer();
  const hostRef = useRef(null);
  const glowCanvas = useRef(null);
  const washCanvas = useRef(null);
  const engineRef = useRef(null);
  const glowRef = useScreenRect(stageRef, true);
  const live = current.liveStatus === 'live';

  useEffect(() => {
    const engine = createGlowEngine({ host: hostRef.current, canvases: [glowCanvas.current, washCanvas.current], getTimes });
    engineRef.current = engine;
    return () => { engine.destroy(); engineRef.current = null; };
  }, [getTimes]);
  useEffect(() => { engineRef.current?.load(live ? null : current.id); }, [current.id, live]);
  useEffect(() => { engineRef.current?.setPlaying(status === 'playing'); }, [status]);

  return (
    <div ref={hostRef} className="cinema-light" data-state={lightState(status)} data-glow="none">
      <div className="cinema-ambient"><canvas ref={washCanvas} /></div>
      <div ref={glowRef} className="cinema-glow"><canvas ref={glowCanvas} /></div>
    </div>
  );
}

export function CinemaBackdrop() {
  const { current } = usePlayer();
  const [level] = useSetting('cinemaAmbient');
  const [grain] = useSetting('cinemaGrain');
  const lit = !!current && level !== 'off';
  return (
    <div className="cinema-backdrop" data-ambient={level} aria-hidden="true">
      {lit ? <AmbientLight /> : null}
      <div className="cinema-vignette" />
      {grain ? <div className="cinema-grain" /> : null}
    </div>
  );
}

/**
 * ⚠ POLICY_REVIEW — the film look ON the picture (inside the player frame, so it stays in full
 * screen): vignette, a teal-and-amber tone, grain, optional letterbox bars. The colour grade
 * itself is a CSS filter on the iframe ([data-film] in index.css). Never catches the mouse.
 */
export function CinemaFilmLook() {
  const [film] = useSetting('cinemaFilmLook');
  const [bars] = useSetting('cinemaLetterbox');
  const [grain] = useSetting('cinemaGrain');
  if (POLICY_SAFE) return null;
  return (
    <div className="film-look" aria-hidden="true">
      {film ? <><div className="film-tone" /><div className="film-vignette" />{grain ? <div className="film-grain" /> : null}</> : null}
      {bars ? <><div className="film-bar film-bar-top" /><div className="film-bar film-bar-bottom" /></> : null}
    </div>
  );
}

/**
 * The top row of the room (never on the picture): the app's logo in the top-left corner and the
 * way out (✕, or T / Esc) in the top-right corner. Both fade with the cursor while it plays.
 */
export function CinemaTopBar() {
  const { toggleFocus } = useUi();
  const { current } = usePlayer();
  return (
    <header className="cinema-top">
      <h1 className="sr-only">Cinema mode{current && !current.unresolved ? `: ${current.title}` : ''}</h1>
      <span className="cinema-logo chrome-fade cinema-enter" aria-label="Calmplay" role="img">
        <Logo size="sm" nameClassName="cinema-logo-name" />
      </span>
      <button type="button" className="cinema-btn cinema-exit chrome-fade cinema-enter" onClick={toggleFocus} aria-label="Exit cinema mode" title="Exit cinema  T / Esc">
        <CloseIcon size={16} />
      </button>
    </header>
  );
}
