import { useState } from 'react';
import { usePlayer, isPlayingStatus } from '@/features/player/PlayerProvider';
import { usePlaybackClock, endsAtFrom } from '@/features/player/usePlaybackClock';
import { useChapters } from '@/features/chapters/useChapters';
import { chapterAt } from '@/lib/chapters';
import { useSetting } from '@/features/settings/settingsRepo';
import { useUi } from '@/features/ui/UiProvider';
import { formatClock, formatDuration } from '@/lib/format';
import { PreviousIcon, NextIcon, PlayIcon, PauseIcon, CaptionsIcon, ExpandIcon, CloseIcon, WaveIcon } from '@/components/icons';

/*
 * Cinema mode (T) — the app becomes a dark theatre around the video:
 *   · CinemaBackdrop: black room, a soft glow taken from the video's picture (like YouTube's
 *     ambient mode), a vignette and a whisper of film grain. The lights dim when it opens.
 *   · CinemaTopBar: "Now showing" + the title, and the way out (T / Esc).
 *   · CinemaControls: under the video — a thin seek line, time, previous / play / next,
 *     "Ends at", captions and full screen.
 * Nothing is ever drawn over the video itself. When the mouse rests, the bars and the cursor fade
 * away (useFocusChrome → .chrome-fade); any movement brings them back.
 */

const ambientUrl = (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

export function CinemaBackdrop() {
  const { current } = usePlayer();
  return (
    <div className="cinema-backdrop" aria-hidden="true">
      {/* Keyed by video: a new picture fades in over the old room colour. */}
      {current ? <div key={current.id} className="cinema-ambient" style={{ backgroundImage: `url("${ambientUrl(current.id)}")` }} /> : null}
      <div className="cinema-vignette" />
      <div className="cinema-grain" />
    </div>
  );
}

export function CinemaTopBar() {
  const { current } = usePlayer();
  const { toggleFocus } = useUi();
  const title = current ? (current.unresolved ? 'YouTube video' : current.title) : '';
  return (
    <header className="cinema-top relative z-1 shrink-0">
      <div className="chrome-fade cinema-enter flex h-14 items-center gap-4 px-4 sm:px-7">
        <span className="flex shrink-0 items-center gap-2 text-white/55">
          <WaveIcon size={18} />
          <span className="hidden text-[13px] font-semibold tracking-wide sm:inline">Calmplay</span>
        </span>
        <span aria-hidden="true" className="hidden h-4 w-px bg-white/15 sm:block" />
        {current ? (
          <div className="flex min-w-0 flex-1 items-baseline gap-3">
            <span className="cinema-eyebrow shrink-0">Now showing</span>
            <span className="truncate text-sm font-semibold text-white/90" title={title}>{title}</span>
            {current.channelTitle ? <span className="hidden shrink-0 truncate text-[13px] text-white/45 md:inline">{current.channelTitle}</span> : null}
          </div>
        ) : <div className="flex-1" />}
        <button type="button" className="cinema-btn" onClick={toggleFocus} aria-label="Exit cinema mode" title="Exit cinema  T / Esc">
          <CloseIcon size={18} />
        </button>
      </div>
    </header>
  );
}

export function CinemaControls() {
  const { current, status, togglePlay, playNext, playPrevious, toggleCaptions, toggleFullscreen, seekTo } = usePlayer();
  const [captions] = useSetting('captions');
  const times = usePlaybackClock(!!current, 250);
  const playing = isPlayingStatus(status);
  const live = current?.liveStatus === 'live';
  const ends = live ? null : endsAtFrom(times);
  const duration = times?.duration || 0;
  const position = Math.min(times?.position || 0, duration || Infinity);
  const { chapters } = useChapters();
  const chapter = chapterAt(chapters, position);
  const marks = duration > 0 ? chapters.slice(1).map((c) => c.start / duration).filter((f) => f > 0 && f < 1) : [];

  return (
    <div className="player-fit player-fit-anim cinema-controls chrome-fade cinema-enter" role="group" aria-label="Cinema controls">
      {!live ? <SeekLine position={position} duration={duration} onSeek={seekTo} marks={marks} chapters={chapters} /> : <div className="h-3.5" />}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        <div className="min-w-0 text-[13px] tabular-nums text-white/70">
          {live ? <span className="cinema-live">Live</span> : (
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="shrink-0">{formatDuration(position) || '0:00'}<span className="text-white/35"> / {formatDuration(duration) || '0:00'}</span></span>
              {chapter ? <span className="hidden truncate text-white/55 md:inline" title={chapter.title}>· {chapter.title}</span> : null}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" className="cinema-btn" onClick={playPrevious} aria-label="Previous" title="Previous  P"><PreviousIcon size={18} /></button>
          <button type="button" className="cinema-btn cinema-btn-main" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'} title={`${playing ? 'Pause' : 'Play'}  K`}>
            {playing ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
          </button>
          <button type="button" className="cinema-btn" onClick={() => playNext()} aria-label="Next" title="Next  N"><NextIcon size={18} /></button>
        </div>
        <div className="flex min-w-0 items-center justify-end gap-1.5">
          {ends && status !== 'ended' ? (
            <span className="mr-1 hidden truncate text-[13px] tabular-nums text-white/55 sm:inline" title={times.rate !== 1 ? `At ${times.rate}× speed` : undefined}>
              Ends at <b className="font-semibold text-white/85">{formatClock(ends.endsAt)}</b>
            </span>
          ) : null}
          <button type="button" className="cinema-btn" onClick={toggleCaptions} aria-pressed={!!captions} aria-label="Captions" title={`Captions: ${captions ? 'on' : 'off'}  C`}><CaptionsIcon size={18} /></button>
          <button type="button" className="cinema-btn" onClick={toggleFullscreen} aria-label="Full screen" title="Full screen  F"><ExpandIcon size={18} /></button>
        </div>
      </div>
    </div>
  );
}

/** Thin line under the video: how far it is; click or drag to jump; ← → when focused. */
function SeekLine({ position, duration, onSeek, marks = [], chapters = [] }) {
  const [hover, setHover] = useState(null); // fraction under the mouse
  const fraction = duration > 0 ? position / duration : 0;
  const at = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width || 1)));
  };
  const seek = (e) => { if (duration > 0) onSeek(at(e) * duration); };
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Seek"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(position)}
      aria-valuetext={`${formatDuration(position) || '0:00'} of ${formatDuration(duration) || '0:00'}`}
      className="cinema-seek"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); seek(e); }}
      onPointerMove={(e) => { setHover(at(e)); if (e.buttons === 1) seek(e); }}
      onPointerLeave={() => setHover(null)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        e.stopPropagation();
        onSeek(Math.max(0, position + (e.key === 'ArrowRight' ? 5 : -5)));
      }}
    >
      <div className="cinema-seek-track">
        <div className="cinema-seek-fill" style={{ transform: `scaleX(${fraction})` }} />
        {/* Chapter breaks: small gaps in the line, like YouTube's. */}
        {marks.map((f) => <span key={f} className="cinema-seek-mark" style={{ left: `${f * 100}%` }} />)}
      </div>
      {hover != null && duration > 0 ? (
        <span className="cinema-seek-tip" style={{ left: `${hover * 100}%` }}>
          {chapterAt(chapters, hover * duration) ? <span className="block max-w-56 truncate font-semibold">{chapterAt(chapters, hover * duration).title}</span> : null}
          {formatDuration(hover * duration) || '0:00'}
        </span>
      ) : null}
    </div>
  );
}
