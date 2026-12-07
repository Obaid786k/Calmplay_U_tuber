import { historyRowToVideo } from '@/features/history/historyRepo';
import VideoRow from '@/components/ui/VideoRow';
import { PlusIcon, DeleteIcon, BarsIcon } from '@/components/icons';

/**
 * One played video, shared by the panel's Recent tab and the History page.
 * Thumbnail = play again, + = add to queue, red bin = remove (the caller shows the Undo toast).
 * `isCurrent` swaps the time for a teal "Playing now".
 */
export default function HistoryRow({ row, when, isCurrent, playing, onPlay, onAdd, onRemove }) {
  const video = historyRowToVideo(row);
  return (
    <VideoRow
      video={video}
      playLabel="Play again"
      onPlay={() => onPlay(video)}
      className={isCurrent ? 'bg-secondary-soft/60' : ''}
      badge={isCurrent && playing ? <span className="text-secondary"><BarsIcon size={11} /></span> : null}
      meta={(
        <span className={isCurrent ? 'text-secondary-soft-ink' : ''}>
          {isCurrent ? 'Playing now' : when}{row.channelTitle ? ` · ${row.channelTitle}` : ''}
        </span>
      )}
      actions={(
        <>
          <button type="button" className="ib ib-ghost" style={{ '--size': '34px' }} onClick={() => onAdd(video)} aria-label={`Add to queue: ${row.title}`} title="Add to queue"><PlusIcon size={16} strokeWidth={2} /></button>
          <button type="button" className="ib ib-danger" style={{ '--size': '34px' }} onClick={() => onRemove(row.videoId)} aria-label={`Remove from history: ${row.title}`} title="Remove"><DeleteIcon size={16} /></button>
        </>
      )}
    />
  );
}
