import { usePlayer } from '@/features/player/PlayerProvider';
import { useSetting } from '@/features/settings/settingsRepo';
import { useQueue } from '@/features/queue/useQueue';
import { PreviousIcon, NextIcon, RepeatOneIcon, CopyIcon, ExternalIcon, BarsIcon, PauseIcon, PlayIcon, InfoIcon } from '@/components/icons';
import { formatAgo, formatCount } from '@/lib/format';
import { watchUrl } from '@/lib/youtubeUrl';
import Trending from '@/features/player/Trending';

const STATUS_BADGE = {
  playing: { cls: 'badge-playing', text: 'Playing' },
  buffering: { cls: 'badge-playing', text: 'Loading' },
  loading: { cls: 'badge-playing', text: 'Loading' },
  paused: { cls: 'badge-count', text: 'Paused' },
  cued: { cls: 'badge-count', text: 'Ready' },
  ended: { cls: 'badge-count', text: 'Finished' },
};

export default function NowPlaying() {
  const { current, status, error, note, playNext, playPrevious, retry, skip, copyLink, togglePlay, pendingAdvance } = usePlayer();
  const isPlaying = status === 'playing' || status === 'buffering';
  const [repeatOne, setRepeatOne] = useSetting('repeatOne');
  const { rows } = useQueue();

  if (!current) return <Trending />;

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
          <span className="text-primary-soft-ink">{note.kind === 'pause' || pendingAdvance ? <PauseIcon size={18} /> : <InfoIcon size={18} />}</span>
          {note.text}
        </div>
      ) : null}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-1.5">
          <h1 className="player-title m-0 line-clamp-2 text-xl font-bold leading-[1.35] tracking-[-0.01em]" title={current.title}>
            {current.unresolved ? 'YouTube video' : current.title}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-muted">
            {badge ? (
              <span className={`badge ${badge.cls}`}>
                {badge.cls === 'badge-playing' ? <BarsIcon size={11} /> : null}
                {badge.cls === 'badge-live' ? <span className="h-1.5 w-1.5 rounded-full bg-current" /> : null}
                {badge.text}
              </span>
            ) : null}
            {current.channelTitle ? (
              channelUrl
                ? <a href={channelUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink">{current.channelTitle}</a>
                : <span className="font-semibold text-ink">{current.channelTitle}</span>
            ) : null}
            {meta.map((m) => (<span key={m} className="before:mr-2 before:content-['·']">{m}</span>))}
            {current.madeForKids ? <span className="badge badge-count">Made for kids</span> : null}
          </div>
        </div>

        {/*
          Two groups, each with its own job:
            playback — Previous · Play/Pause (primary: the main button) · Next
            tools    — Repeat (toggle: grey off / solid on) · Copy link · Open on YouTube
          (Shuffle and Loop live with the queue they change, in the queue header.)
        */}
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Playback" className="flex items-center gap-0.5 rounded-xl border border-line bg-surface p-[3px]">
            <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '38px' }} onClick={playPrevious} aria-label="Previous" title="Previous  P"><PreviousIcon size={18} /></button>
            <button type="button" className="ib ib-primary" style={{ '--size': '38px' }} onClick={togglePlay} aria-label={isPlaying ? 'Pause' : 'Play'} title={`${isPlaying ? 'Pause' : 'Play'}  K`}>
              {isPlaying ? <PauseIcon size={18} /> : <PlayIcon size={18} />}
            </button>
            <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '38px' }} onClick={() => playNext()} aria-label="Next" title="Next  N"><NextIcon size={18} /></button>
          </div>
          <div role="group" aria-label="Tools" className="flex items-center gap-0.5 rounded-xl border border-line bg-surface p-[3px]">
            <button type="button" className="ib ib-ghost" style={{ '--size': '38px' }} onClick={() => setRepeatOne(!repeatOne)} aria-pressed={!!repeatOne} aria-label="Repeat this video" title={`Repeat this video: ${repeatOne ? 'on' : 'off'}  R`}><RepeatOneIcon size={18} /></button>
            <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-line" />
            <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '38px' }} onClick={copyLink} aria-label="Copy link" title="Copy link  C"><CopyIcon size={18} /></button>
            <a className="ib ib-ghost ib-sec" style={{ '--size': '38px' }} href={ytUrl} target="_blank" rel="noopener noreferrer" aria-label="Open on YouTube" title="Open on YouTube"><ExternalIcon size={18} /></a>
          </div>
        </div>
      </div>

      {current.description ? (
        <details className="np-desc rounded-xl border border-line bg-surface text-sm text-ink-2">
          <summary className="cursor-pointer px-3.5 py-2.5 text-[13px] font-semibold">Description</summary>
          <p className="m-0 whitespace-pre-line px-3.5 pb-3">{current.description}</p>
        </details>
      ) : null}
    </section>
  );
}
