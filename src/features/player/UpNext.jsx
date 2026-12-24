import { usePlayer } from '@/features/player/PlayerProvider';
import { useQueue } from '@/features/queue/useQueue';
import { nextRow } from '@/features/queue/nextRow';
import { useUi } from '@/features/ui/UiProvider';
import { thumbnailUrl } from '@/lib/youtubeUrl';
import { ChevronRightIcon, HistoryIcon, QueueListIcon } from '@/components/icons';

/**
 * Phones and tablets, right under the video's buttons (like YouTube's "Up next" bar): what plays
 * after this and how much is waiting — a tap opens the queue — and Recent beside it. Both open the
 * side panel as a sheet over the page; the video plays on behind it.
 * From lg up the panel itself is beside the player, so this isn't shown.
 */
export default function UpNext() {
  const { queueRow } = usePlayer();
  const { rows } = useQueue();
  const { setView } = useUi();
  const next = nextRow(rows, queueRow);
  const waiting = rows.filter((r) => r.id !== queueRow?.id).length;
  const title = next ? (next.unresolved ? 'YouTube video' : next.title) : 'Nothing in your queue yet';

  return (
    <div className="up-next lg:hidden" role="group" aria-label="Up next">
      <button type="button" className="up-next-main" onClick={() => setView('queue')} aria-label={next ? `Up next: ${title}. Open the queue, ${waiting} waiting` : 'Open the queue'}>
        <span className="up-next-thumb" aria-hidden="true">
          {next ? <img src={next.thumbnailUrl || thumbnailUrl(next.videoId)} alt="" loading="lazy" /> : <QueueListIcon size={20} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="up-next-label">Up next{waiting ? ` · ${waiting} in queue` : ''}</span>
          <span className="up-next-title">{title}</span>
        </span>
        <ChevronRightIcon size={18} />
      </button>
      <button type="button" className="up-next-recent" onClick={() => setView('recent')} aria-label="Recently played">
        <HistoryIcon size={20} />
        Recent
      </button>
    </div>
  );
}
