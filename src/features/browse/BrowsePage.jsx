import { useUi } from '@/features/ui/UiProvider';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useQueue } from '@/features/queue/useQueue';
import { useHistory } from '@/features/history/useHistory';
import { historyRowToVideo } from '@/features/history/historyRepo';
import { rowToVideo } from '@/features/queue/queueRepo';
import { usePlaylistSummaries, usePlaylistActions } from '@/features/playlists/usePlaylists';
import { useMix } from '@/features/mix/useMix';
import VideoCard from '@/components/ui/VideoCard';
import EmptyState from '@/components/ui/EmptyState';
import { formatAgo } from '@/lib/format';
import { BackIcon, ChevronRightIcon, PlusIcon, BookmarkIcon, PlaylistIcon, PlayIcon, MiniPlayerIcon, RefreshIcon } from '@/components/icons';

const RECENT_CARDS = 8;
const QUEUE_CARDS = 8;

/**
 * Browse (I): the video shrinks to the mini player and this page gets the whole space — what's
 * up next in your queue, what you played lately and your playlists, as big cards. I again (or
 * the mini player's expand button, or Esc) makes the video big again. "Mix for you" comes first.
 */
export default function BrowsePage() {
  const { closePage, setView, openPlaylist, openLibrary, openSave } = useUi();
  const { current, status, playNow, playFromQueue, queueRowId } = usePlayer();
  const { rows: queue, add } = useQueue();
  const { rows: history } = useHistory();
  const lists = usePlaylistSummaries() ?? [];
  const { mix, refresh } = useMix(8);
  const { playVideos } = usePlaylistActions();
  const playing = status === 'playing';

  const upNext = queue.filter((r) => r.id !== queueRowId).slice(0, QUEUE_CARDS);
  const recent = history.filter((r) => r.videoId !== current?.id).slice(0, RECENT_CARDS);
  const empty = !upNext.length && !recent.length && !lists.length && !mix?.length;

  return (
    <section aria-labelledby="browse-title" className="page-in mx-auto flex w-full max-w-350 flex-col gap-7">
      <header className="page-head flex items-center gap-3">
        <button type="button" className="page-back ib ib-ghost" onClick={closePage} aria-label="Back to player" title="Back to player  I">
          <BackIcon size={18} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 id="browse-title" className="m-0 text-xl font-bold leading-tight tracking-[-0.01em] @xl/stage:text-2xl">Browse</h1>
          <p className="m-0 text-[13px] text-ink-muted">{current ? 'The video keeps playing in the corner — press I to make it big again' : 'Your queue, recent videos and playlists'}</p>
        </div>
        {current ? (
          <button type="button" className="btn hidden @xl/stage:inline-flex" onClick={closePage} title="Back to player  I"><MiniPlayerIcon size={16} />Big player</button>
        ) : null}
      </header>

      {empty ? (
        <div className="rounded-2xl border border-dashed border-line-strong">
          <EmptyState icon={PlayIcon} title="Nothing here yet" hint="Paste a YouTube link (L or Ctrl + V) or search (/) — your queue, history and playlists show up here." />
        </div>
      ) : null}

      {mix?.length >= 3 ? (
        <Shelf
          title="Mix for you"
          sub="Made on this device from your history and playlists"
          more={{ label: 'Play mix', Icon: PlayIcon, onClick: () => playVideos(mix.map((m) => m.video)) }}
          extra={<button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '32px' }} onClick={refresh} aria-label="New mix" title="New mix"><RefreshIcon size={16} /></button>}
        >
          {mix.map(({ video, reason }) => (
            <VideoCard
              key={video.id}
              video={video}
              onPlay={() => playNow(video)}
              meta={reason}
              actions={(
                <>
                  <CardSave onClick={() => openSave([video])} title={video.title} />
                  <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '30px' }} onClick={() => add([video])} aria-label={`Add to queue: ${video.title}`} title="Add to queue"><PlusIcon size={15} strokeWidth={2} /></button>
                </>
              )}
            />
          ))}
        </Shelf>
      ) : null}

      {upNext.length ? (
        <Shelf title="Up next in your queue" more={{ label: 'Open queue', onClick: () => { closePage(); setView('queue'); } }}>
          {upNext.map((r) => (
            <VideoCard
              key={r.id}
              video={rowToVideo(r)}
              playLabel="Play from queue"
              onPlay={() => playFromQueue(r.id)}
              isCurrent={current?.id === r.videoId}
              playing={playing}
              actions={<CardSave onClick={() => openSave([rowToVideo(r)])} title={r.title} />}
            />
          ))}
        </Shelf>
      ) : null}

      {recent.length ? (
        <Shelf title="Jump back in" more={{ label: 'History', onClick: () => openLibrary('history') }}>
          {recent.map((r) => (
            <VideoCard
              key={r.videoId}
              video={historyRowToVideo(r)}
              playLabel="Play again"
              onPlay={() => playNow(historyRowToVideo(r))}
              meta={formatAgo(r.playedAt)}
              actions={(
                <>
                  <CardSave onClick={() => openSave([historyRowToVideo(r)])} title={r.title} />
                  <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '30px' }} onClick={() => add([historyRowToVideo(r)])} aria-label={`Add to queue: ${r.title}`} title="Add to queue"><PlusIcon size={15} strokeWidth={2} /></button>
                </>
              )}
            />
          ))}
        </Shelf>
      ) : null}

      {lists.length ? (
        <Shelf title="Your playlists" more={{ label: 'All playlists', onClick: () => openLibrary('playlists') }}>
          {lists.slice(0, 8).map((p) => (
            <button key={p.id} type="button" className="pl-card" onClick={() => openPlaylist(p.id)} aria-label={`Open playlist ${p.name}`}>
              <span className="pl-cover">
                <span className="pl-cover-main">{p.thumbs[0]?.url ? <img src={p.thumbs[0].url} alt="" loading="lazy" /> : <PlaylistIcon size={28} />}</span>
                <span className="pl-count"><PlayIcon size={11} />{p.count}</span>
              </span>
              <span className="truncate px-0.5 text-[13.5px] font-semibold text-ink">{p.name}</span>
            </button>
          ))}
        </Shelf>
      ) : null}
    </section>
  );
}

function Shelf({ title, sub, more, extra, children }) {
  return (
    <section className="flex flex-col gap-3" aria-label={title}>
      <div className="flex items-center justify-between gap-3 px-1">
        <div className="min-w-0">
          <h2 className="m-0 text-base font-bold tracking-[-0.005em]">{title}</h2>
          {sub ? <p className="m-0 truncate text-xs text-ink-muted">{sub}</p> : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {extra}
          {more ? (
            <button type="button" className="btn btn-ghost h-8 px-2.5 text-[13px]" onClick={more.onClick}>
              {more.Icon ? <more.Icon size={14} /> : null}{more.label}{more.Icon ? null : <ChevronRightIcon size={15} />}
            </button>
          ) : null}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-x-2 gap-y-4 @2xl/stage:grid-cols-3 @5xl/stage:grid-cols-4">{children}</div>
    </section>
  );
}

function CardSave({ onClick, title }) {
  return (
    <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '30px' }} onClick={onClick} aria-label={`Save to playlist: ${title}`} title="Save to playlist">
      <BookmarkIcon size={15} />
    </button>
  );
}
