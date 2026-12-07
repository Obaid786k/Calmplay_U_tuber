import { historyRowToVideo } from '@/features/history/historyRepo';
import Thumbnail from '@/components/ui/Thumbnail';
import { PlusIcon, DeleteIcon, BarsIcon } from '@/components/icons';

/**
 * One played video on the History page: a big thumbnail (sized by the space the page has),
 * a two-line title that plays it again, channel, when it was watched and how often.
 * Actions on the right: add to queue (secondary) and remove (danger, with Undo toast).
 */
export default function HistoryCard({ row, when, isCurrent, playing, onPlay, onAdd, onRemove }) {
  const video = historyRowToVideo(row);
  const plays = row.playCount ?? 1;
  return (
    <article
      className={`group flex items-start gap-3 rounded-2xl p-2 transition-colors duration-200 @xl/stage:gap-4 ${isCurrent ? 'bg-secondary-soft/60' : 'hover:bg-surface'}`}
    >
      <div className="w-36 shrink-0 @xl/stage:w-48 @5xl/stage:w-60">
        <Thumbnail video={video} fluid label="Play again" onPlay={() => onPlay(video)} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 pt-0.5">
        <button
          type="button"
          onClick={() => onPlay(video)}
          className="line-clamp-2 border-0 bg-transparent p-0 text-left text-[14px] font-semibold leading-snug text-ink transition-colors hover:text-primary-soft-ink @xl/stage:text-[15px]"
        >
          {row.title}
        </button>
        {row.channelTitle ? <div className="truncate text-[13px] text-ink-2">{row.channelTitle}</div> : null}
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
          {isCurrent ? (
            <span className="badge badge-playing">{playing ? <BarsIcon size={11} /> : null}Playing now</span>
          ) : (
            <span>{when}</span>
          )}
          {plays > 1 ? <span className="before:mr-2 before:content-['·']">Played {plays}×</span> : null}
          {row.liveStatus === 'live' ? <span className="badge badge-live"><span className="h-1.5 w-1.5 rounded-full bg-current" />Live</span> : null}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-0.5 self-center">
        <button type="button" className="ib ib-ghost ib-sec" onClick={() => onAdd(video)} aria-label={`Add to queue: ${row.title}`} title="Add to queue">
          <PlusIcon size={17} strokeWidth={2} />
        </button>
        <button type="button" className="ib ib-danger" onClick={() => onRemove(row.videoId)} aria-label={`Remove from history: ${row.title}`} title="Remove from history">
          <DeleteIcon size={17} />
        </button>
      </div>
    </article>
  );
}
