import Thumbnail from '@/components/ui/Thumbnail';
import { BarsIcon } from '@/components/icons';

/**
 * A video as a grid card (Home, suggestions): thumbnail, two-line title, channel and a small
 * line under it. The thumbnail and the title both play; `actions` sit at the right of the text —
 * from lg up beside the title; on phones and tablets, where they're finger-sized, beside the two
 * small lines, so the title keeps the card's whole width.
 */
export default function VideoCard({ video, onPlay, playLabel = 'Play now', meta, isCurrent, playing, actions }) {
  const title = video.unresolved ? 'YouTube video' : video.title;
  return (
    <article className={`group flex flex-col gap-2 rounded-2xl p-1.5 transition-colors duration-200 ${isCurrent ? 'bg-secondary-soft/60' : 'hover:bg-surface'}`}>
      <Thumbnail video={video} fluid label={playLabel} onPlay={onPlay} />
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-1 px-0.5 lg:grid-rows-[auto_1fr]">
          <button type="button" onClick={onPlay} disabled={!onPlay} className={`line-clamp-2 min-w-0 border-0 bg-transparent p-0 text-left text-[13.5px] font-semibold leading-snug text-ink transition-colors hover:text-primary-soft-ink ${actions ? 'max-lg:col-span-2' : 'col-span-2'}`} title={title}>
            {title}
          </button>
          <div className={`mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-ink-muted ${actions ? 'max-lg:row-start-2 max-lg:min-h-10' : 'col-span-2'}`}>
            {isCurrent ? <span className="badge badge-playing">{playing ? <BarsIcon size={11} /> : null}{playing ? 'Playing' : 'Now'}</span> : null}
            <span className="card-meta">{video.channelTitle ? <span>{video.channelTitle}</span> : null}{video.channelTitle && meta ? <i> · </i> : null}{meta ? <span>{meta}</span> : null}</span>
          </div>
          {actions ? <div className="flex shrink-0 items-center opacity-80 transition-opacity group-hover:opacity-100 max-lg:row-start-2 lg:col-start-2 lg:row-span-2 lg:row-start-1">{actions}</div> : null}
      </div>
    </article>
  );
}
