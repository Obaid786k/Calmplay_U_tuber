import { usePlayer, isPlayingStatus } from '@/features/player/PlayerProvider';
import SleepTimerButton from '@/features/player/SleepTimerButton';
import MoreMenu from '@/features/player/MoreMenu';
import UpNext from '@/features/player/UpNext';
import { useSetting } from '@/features/settings/settingsRepo';
import { useQueue } from '@/features/queue/useQueue';
import { usePlaybackClock, endsAtFrom } from '@/features/player/usePlaybackClock';
import { useChapters, useCurrentChapter } from '@/features/chapters/useChapters';
import { useUi } from '@/features/ui/UiProvider';
import { PreviousIcon, NextIcon, RepeatOneIcon, CopyIcon, ExternalIcon, BarsIcon, PauseIcon, PlayIcon, InfoIcon, SleepIcon, CaptionsIcon, LinkIcon, ClockIcon, BookmarkIcon, MiniPlayerIcon, ChaptersIcon, ChevronRightIcon, NoteIcon } from '@/components/icons';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { formatAgo, formatCount, formatClock, formatDuration } from '@/lib/format';
import { watchUrl } from '@/lib/youtubeUrl';
import Trending from '@/features/player/Trending';
import EmptyState from '@/components/ui/EmptyState';
import { FEATURES } from '@/config/app';

const STATUS_BADGE = {
  playing: { cls: 'badge-playing', text: 'Playing' },
  buffering: { cls: 'badge-playing', text: 'Loading' },
  loading: { cls: 'badge-playing', text: 'Loading' },
  paused: { cls: 'badge-count', text: 'Paused' },
  cued: { cls: 'badge-count', text: 'Ready' },
  ended: { cls: 'badge-count', text: 'Finished' },
};

export default function NowPlaying() {
  const { current, status, error, note, quality, playNext, playPrevious, retry, skip, copyLink, togglePlay, toggleCaptions, pendingAdvance } = usePlayer();
  const [captions] = useSetting('captions');
  const isPlaying = isPlayingStatus(status);
  const [repeatOne, setRepeatOne] = useSetting('repeatOne');
  const { rows } = useQueue();
  const { openSave, toggleBrowse } = useUi();
  const { chapters } = useChapters();
  const hasChapters = chapters.length > 0;
  // Is this video in any of your playlists? (the Save button shows it, like YouTube's)
  const saved = useLiveQuery(() => (current ? db.playlistItems.where('videoId').equals(current.id).count() : 0), [current?.id], 0);

  if (!current) {
    if (FEATURES.suggestions) return <Trending />;
    // Suggestions are switched off for now: a calm hint instead of sample videos.
    return (
      <section aria-label="Nothing playing" className="player-fit player-fit-anim">
        <EmptyState icon={LinkIcon} title="Nothing playing yet" hint="Paste a YouTube link at the top (L), search (/), or play something from your queue." />
      </section>
    );
  }

  const badge = current.liveStatus === 'live' ? { cls: 'badge-live', text: 'Live' } : STATUS_BADGE[status];
  const ytUrl = watchUrl(current.id);
  const channelUrl = /^UC[\w-]{22}$/.test(current.channelId || '') ? `https://www.youtube.com/channel/${current.channelId}` : null;
  const meta = [current.viewCount != null ? `${formatCount(current.viewCount)} views` : null, formatAgo(current.publishedAt)].filter(Boolean);

  return (
    <section aria-label="Now playing" className="player-fit player-fit-anim player-info flex flex-col gap-3">
      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-warning-soft text-warning"><InfoIcon size={16} strokeWidth={2} /></span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">{error.title}</div>
            {error.detail ? <div className="text-xs text-ink-muted">{error.detail}</div> : null}
          </div>
          {error.offerYouTube ? <a className="btn btn-primary no-underline hover:no-underline" href={ytUrl} target="_blank" rel="noopener noreferrer"><ExternalIcon size={16} />Watch on YouTube</a> : null}
          {error.canRetry ? <button type="button" className="btn" onClick={retry}>Try again</button> : null}
          {rows.length ? <button type="button" className="btn btn-ghost" onClick={skip}>Skip</button> : null}
        </div>
      ) : null}

      {note && !error ? (
        <div role="status" className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm">
          <span className="text-primary-soft-ink">{note.kind === 'sleep' ? <SleepIcon size={18} /> : note.kind === 'pause' || pendingAdvance ? <PauseIcon size={18} /> : <InfoIcon size={18} />}</span>
          {note.text}
        </div>
      ) : null}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-1.5">
          <h1 className="player-title m-0 line-clamp-2 text-xl font-bold leading-[1.35] tracking-[-0.01em]" title={current.title}>
            {current.unresolved ? 'YouTube video' : current.title}
          </h1>
          {/* Phones and tablets: one line — the channel gives way, the time left and the quality stay. */}
          <div className="np-meta flex flex-wrap items-center gap-2 text-[13px] text-ink-muted">
            {badge ? (
              <span className={`badge ${badge.cls}`} data-state={current.liveStatus === 'live' ? 'live' : status}>
                {badge.cls === 'badge-playing' ? <BarsIcon size={11} /> : null}
                {badge.cls === 'badge-live' ? <span className="h-1.5 w-1.5 rounded-full bg-current" /> : null}
                {badge.text}
              </span>
            ) : null}
            {current.channelTitle ? (
              channelUrl
                ? <a href={channelUrl} target="_blank" rel="noopener noreferrer" className="np-channel font-semibold text-ink">{current.channelTitle}</a>
                : <span className="np-channel font-semibold text-ink">{current.channelTitle}</span>
            ) : null}
            {meta.map((m) => (<span key={m} className="before:mr-2 before:content-['·']">{m}</span>))}
            {current.madeForKids ? <span className="badge badge-count">Made for kids</span> : null}
            {quality ? <span className="badge badge-count" data-quality={quality} title="What YouTube is streaming now. To change it: the video's own ⚙ → Quality. Lower uses less data."><span className="sr-only">Quality </span>{quality}p</span> : null}
            {current.liveStatus !== 'live' ? <EndsAt status={status} /> : null}
            <ChapterChip />
          </div>
        </div>

        {/*
          Two groups, each with its own job:
            playback — Previous · Play/Pause (primary: the main button) · Next
            tools    — Repeat · Captions · Sleep timer (toggles: grey off / solid on) · Copy link · Open on YouTube
          (Shuffle and Loop live with the queue they change, in the queue header.)
          Phones and tablets (index.css, "Now Playing on phones and tablets"): one grid of equal,
          labelled cells, nothing hidden off the side —
            Repeat · Previous · Play · Next · Sleep
            Save · Captions · Notes · Chapters (or Copy link) · More
          two rows on a phone, one row on a tablet. More holds what's needed less often.
        */}
        <div className="np-actions flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={`np-save btn h-11 rounded-xl px-3.5 ${saved ? 'btn-saved' : ''}`}
            onClick={() => openSave([current])}
            aria-label={saved ? 'Saved to a playlist. Save to playlist' : 'Save to playlist'}
            title="Save to playlist  Shift+S"
          >
            <BookmarkIcon size={17} />{saved ? 'Saved' : 'Save'}
          </button>
          <div role="group" aria-label="Playback" className="np-playback flex items-center gap-0.5 rounded-xl border border-line bg-surface p-0.75">
            <button type="button" className="np-prev ib ib-ghost ib-sec" style={{ '--size': '38px' }} onClick={playPrevious} aria-label="Previous" title="Previous  P"><PreviousIcon size={18} /><span aria-hidden="true" className="np-label">Previous</span></button>
            <button type="button" className="np-play ib ib-primary" style={{ '--size': '38px' }} onClick={togglePlay} aria-label={isPlaying ? 'Pause' : 'Play'} title={`${isPlaying ? 'Pause' : 'Play'}  K`}>
              {isPlaying ? <PauseIcon size={18} /> : <PlayIcon size={18} />}
            </button>
            <button type="button" className="np-next ib ib-ghost ib-sec" style={{ '--size': '38px' }} onClick={() => playNext()} aria-label="Next" title="Next  N"><NextIcon size={18} /><span aria-hidden="true" className="np-label">Next</span></button>
          </div>
          <div role="group" aria-label="Tools" className="np-tools flex items-center gap-0.5 rounded-xl border border-line bg-surface p-0.75">
            <button type="button" className="np-repeat ib ib-ghost" style={{ '--size': '38px' }} onClick={() => setRepeatOne(!repeatOne)} aria-pressed={!!repeatOne} aria-label="Repeat this video" title={`Repeat this video: ${repeatOne ? 'on' : 'off'}  R`}><RepeatOneIcon size={18} /><span aria-hidden="true" className="np-label">Repeat</span></button>
            <button type="button" className="np-captions ib ib-ghost" style={{ '--size': '38px' }} onClick={toggleCaptions} aria-pressed={!!captions} aria-label="Captions" title={`Captions: ${captions ? 'on' : 'off'}  C`}><CaptionsIcon size={18} /><span aria-hidden="true" className="np-label">Captions</span></button>
            <SleepTimerButton />
            {hasChapters ? <ChaptersButton count={chapters.length} /> : null}
            <NotesButton />
            <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-line max-lg:hidden" />
            <button type="button" className="ib ib-ghost ib-sec max-lg:hidden" style={{ '--size': '38px' }} onClick={toggleBrowse} aria-label="Mini player" title="Mini player — back to Home while it plays  I"><MiniPlayerIcon size={18} /></button>
            <button type="button" className={`np-copy ib ib-ghost ib-sec ${hasChapters ? 'max-lg:hidden' : ''}`} style={{ '--size': '38px' }} onClick={copyLink} aria-label="Copy link" title="Copy link  Shift+C"><CopyIcon size={18} /><span aria-hidden="true" className="np-label">Copy link</span></button>
            <a className="ib ib-ghost ib-sec max-lg:hidden" style={{ '--size': '38px' }} href={ytUrl} target="_blank" rel="noopener noreferrer" aria-label="Open on YouTube" title="Open on YouTube"><ExternalIcon size={18} /></a>
          </div>
          <MoreMenu />
        </div>
      </div>

      <UpNext />

      {current.description ? (
        <details className="np-desc rounded-xl border border-line bg-surface text-sm text-ink-2">
          <summary className="cursor-pointer px-3.5 py-2.5 text-[13px] font-semibold">Description</summary>
          <p className="m-0 whitespace-pre-line px-3.5 pb-3">{current.description}</p>
        </details>
      ) : null}
    </section>
  );
}

/**
 * "Ends at 9:42 PM · 12:05 left" — when this video will finish if it keeps playing from now, at
 * the current speed (1.5× ends sooner). Follows seeks, speed changes and pauses (paused, the
 * time moves on with the clock). Not for live streams.
 */
function EndsAt({ status }) {
  const { mainView } = useUi();
  const times = usePlaybackClock(mainView === 'player' && status !== 'error' && status !== 'idle');
  const ends = endsAtFrom(times);
  if (!ends || status === 'ended') return null;
  const rate = times.rate || 1;
  const at = formatClock(ends.endsAt);
  const paused = status === 'paused' || status === 'cued';
  return (
    <span
      className="ends-at"
      data-paused={paused || undefined}
      title={`${paused ? 'If you carry on now, it ends' : 'Ends'} at ${at}${rate !== 1 ? ` (at ${rate}× speed)` : ''}`}
    >
      <ClockIcon size={13} />
      <span><span className="ends-at-word">Ends at </span><b>{at}</b></span>
      <span className="ends-at-left">{formatDuration(ends.leftSec) || '0:00'} left</span>
      {rate !== 1 ? <span className="ends-at-rate">{rate}×</span> : null}
    </span>
  );
}

/** Opens / closes Notes on this video (Shift+N). A dot when the video has notes. */
function NotesButton() {
  const { current } = usePlayer();
  const { notesOpen, toggleNotes } = useUi();
  const count = useLiveQuery(() => (current ? db.notes.where('videoId').equals(current.id).count() : 0), [current?.id], 0);
  return (
    <button
      type="button"
      className="np-notes ib ib-ghost relative"
      style={{ '--size': '38px' }}
      onClick={() => toggleNotes()}
      aria-pressed={notesOpen}
      aria-label={count ? `Notes (${count})` : 'Notes'}
      title={`${count ? `Notes (${count})` : 'Take a note'}  Shift+N`}
    >
      <NoteIcon size={18} />
      <span aria-hidden="true" className="np-label">Notes</span>
      {count ? <span aria-hidden="true" className="note-dot" /> : null}
    </button>
  );
}

/** Opens / closes the Chapters panel (O). Only shown when the video has chapters. */
function ChaptersButton({ count }) {
  const { chaptersOpen, toggleChapters } = useUi();
  return (
    <button type="button" className="np-chapters ib ib-ghost" style={{ '--size': '38px' }} onClick={() => toggleChapters()} aria-pressed={chaptersOpen} aria-label="Chapters" title={`Chapters (${count})  O`}>
      <ChaptersIcon size={18} />
      <span aria-hidden="true" className="np-label">Chapters</span>
    </button>
  );
}

/** "• Setting up ›" — the chapter playing now, like YouTube's chip; a click opens the list. */
function ChapterChip() {
  const { mainView, toggleChapters } = useUi();
  const { current } = useCurrentChapter(mainView === 'player');
  if (!current) return null;
  return (
    <button type="button" className="chapter-chip" onClick={() => toggleChapters(true)} title="Show chapters  O" aria-label={`Chapter ${current.index + 1}: ${current.title}. Show chapters`}>
      <span className="chapter-chip-dot" aria-hidden="true" />
      <span className="truncate">{current.title}</span>
      <ChevronRightIcon size={13} strokeWidth={2.2} />
    </button>
  );
}
