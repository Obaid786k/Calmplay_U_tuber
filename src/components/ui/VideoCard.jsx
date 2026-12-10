import Thumbnail from '@/components/ui/Thumbnail';
import { BarsIcon } from '@/components/icons';

/**
 * A video as a grid card (Browse, suggestions): thumbnail, two-line title, channel and a small
 * line under it. The thumbnail and the title both play; `actions` sit at the top right of the text.
 */
export default function VideoCard({ video, onPlay, playLabel = 'Play now', meta, isCurrent, playing, actions }) {
  const title = video.unresolved ? 'YouTube video' : video.title;
  return (
    <article className={`group flex flex-col gap-2 rounded-2xl p-1.5 transition-colors duration-200 ${isCurrent ? 'bg-secondary-soft/60' : 'hover:bg-surface'}`}>
      <Thumbnail video={video} fluid label={playLabel} onPlay={onPlay} />
      <div className="flex min-w-0 items-start gap-1 px-0.5">
        <div className="min-w-0 flex-1">
          <button type="button" onClick={onPlay} disabled={!onPlay} className="line-clamp-2 border-0 bg-transparent p-0 text-left text-[13.5px] font-semibold leading-snug text-ink transition-colors hover:text-primary-soft-ink" title={title}>
            {title}
          </button>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-ink-muted">
            {isCurrent ? <span className="badge badge-playing">{playing ? <BarsIcon size={11} /> : null}{playing ? 'Playing' : 'Now'}</span> : null}
            <span className="truncate">{[video.channelTitle, meta].filter(Boolean).join(' · ')}</span>
          </div>
        </div>
        {actions ? <div className="flex shrink-0 items-center opacity-80 transition-opacity group-hover:opacity-100">{actions}</div> : null}
      </div>
    </article>
  );
}
