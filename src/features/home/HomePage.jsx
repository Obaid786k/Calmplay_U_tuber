import { useUi } from '@/features/ui/UiProvider';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useQueue } from '@/features/queue/useQueue';
import { useHistory } from '@/features/history/useHistory';
import { historyRowToVideo } from '@/features/history/historyRepo';
import { rowToVideo } from '@/features/queue/queueRepo';
import { usePlaylistSummaries, usePlaylistActions } from '@/features/playlists/usePlaylists';
import { useEndlessMix, MixCards, MixCardSkeleton, MixEmpty, MIN_MIX } from '@/features/mix/MixFeed';
import VideoCard from '@/components/ui/VideoCard';
import { formatAgo } from '@/lib/format';
import { ChevronRightIcon, PlusIcon, BookmarkIcon, PlaylistIcon, PlayIcon, RefreshIcon, SearchIcon, SparkIcon } from '@/components/icons';

const RECENT_CARDS = 8;
const QUEUE_CARDS = 8;
const MIX_PAGE = 12;

/**
 * Home — where Calmplay opens, like YouTube's home: no empty player box, just things to watch.
 * Jump back in (your history), what's up next in your queue, your playlists, then "Mix for you"
 * (suggestions made on this device), endless as you scroll. Play anything and the player opens;
 * a video that's already on keeps playing in the mini player while you're here.
 */
export default function HomePage() {
  const { setView, openPlaylist, openLibrary, openSave } = useUi();
  const { current, status, playNow, playFromQueue, queueRowId } = usePlayer();
  const { rows: queue, add } = useQueue();
  const { rows: recent, loading: historyLoading } = useHistory({ latest: RECENT_CARDS });
  const lists = usePlaylistSummaries() ?? [];
  const { playVideos } = usePlaylistActions();
  const feed = useEndlessMix(MIX_PAGE, true, { keep: 'home' }); // back to Home: where you were, not at its top
  const { mix, refresh } = feed;
  const playing = status === 'playing';

  const upNext = queue.filter((r) => r.id !== queueRowId).slice(0, QUEUE_CARDS);
  const brandNew = !historyLoading && !recent.length && !queue.length && !lists.length;
  const focusSearch = () => document.getElementById('search-input')?.focus();

  return (
    <section aria-labelledby="home-title" className="page-in mx-auto flex w-full max-w-350 flex-col gap-7">
      <header className="page-head flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 id="home-title" className="m-0 text-xl font-bold leading-tight tracking-[-0.01em] @xl/stage:text-2xl">Home</h1>
          <p className="m-0 text-[13px] text-ink-muted">{current ? 'Your video keeps playing in the mini player — tap it to open the player' : 'Pick something to watch — the player opens when you play'}</p>
        </div>
      </header>

      {brandNew ? (
        <div className="home-welcome">
          <span className="home-welcome-icon" aria-hidden="true"><PlayIcon size={22} /></span>
          <div className="min-w-0 flex-1">
            <h2 className="m-0 text-base font-bold">Welcome to Calmplay</h2>
            <p className="m-0 mt-1 text-[13px] leading-relaxed text-ink-muted">Paste a YouTube link or search to start. What you watch shows up here — to jump back in, and as your own Mix.</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={focusSearch}><SearchIcon size={15} />Search or paste a link</button>
        </div>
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
              isCurrent={current?.id === r.videoId}
              playing={playing}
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

      {upNext.length ? (
        <Shelf title="Up next in your queue" more={{ label: 'Open queue', onClick: () => setView('queue') }}>
          {upNext.map((r) => (
            <VideoCard
              key={r.id}
              video={rowToVideo(r)}
              playLabel="Play from queue"
              onPlay={() => playFromQueue(r.id)}
              actions={<CardSave onClick={() => openSave([rowToVideo(r)])} title={r.title} />}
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

      {/* Mix for you: last, because it goes on as you scroll. */}
      {!brandNew ? (
        <section className="flex flex-col gap-3" aria-label="Mix for you">
          <div className="flex items-center justify-between gap-3 px-1">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-soft-ink"><SparkIcon size={17} /></span>
              <div className="min-w-0">
                <h2 className="m-0 text-base font-bold tracking-[-0.005em]">Mix for you</h2>
                <p className="m-0 truncate text-xs text-ink-muted">Made on this device from your history and playlists</p>
              </div>
            </div>
            {mix?.length >= MIN_MIX ? (
              <div className="flex shrink-0 items-center gap-1">
                <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '32px' }} onClick={refresh} aria-label="New mix" title="New mix"><RefreshIcon size={16} /></button>
                <button type="button" className="btn btn-ghost h-8 px-2.5 text-[13px]" onClick={() => playVideos(mix.map((m) => m.video))}><PlayIcon size={14} />Play mix</button>
              </div>
            ) : null}
          </div>
          {!mix ? (
            <div className="grid grid-cols-2 gap-x-2 gap-y-4 @2xl/stage:grid-cols-3 @5xl/stage:grid-cols-4" aria-busy="true">
              <MixCardSkeleton /><MixCardSkeleton /><MixCardSkeleton className="hidden @2xl/stage:flex" /><MixCardSkeleton className="hidden @5xl/stage:flex" />
            </div>
          ) : mix.length >= MIN_MIX ? (
            <MixCards feed={feed} onPlay={playNow} onSave={(v) => openSave([v])} onAdd={(v) => add([v])} />
          ) : (
            <MixEmpty hasHistory={recent.length > 0} />
          )}
        </section>
      ) : null}
    </section>
  );
}

function Shelf({ title, sub, more, children }) {
  return (
    <section className="flex flex-col gap-3" aria-label={title}>
      <div className="flex items-center justify-between gap-3 px-1">
        <div className="min-w-0">
          <h2 className="m-0 text-base font-bold tracking-[-0.005em]">{title}</h2>
          {sub ? <p className="m-0 truncate text-xs text-ink-muted">{sub}</p> : null}
        </div>
        {more ? (
          <button type="button" className="btn btn-ghost h-8 shrink-0 px-2.5 text-[13px]" onClick={more.onClick}>
            {more.label}<ChevronRightIcon size={15} />
          </button>
        ) : null}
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
