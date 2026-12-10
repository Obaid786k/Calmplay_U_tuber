import { useState } from 'react';
import { useUi } from '@/features/ui/UiProvider';
import { usePlaylistSummaries, usePlaylistActions } from '@/features/playlists/usePlaylists';
import { NewPlaylistForm } from '@/features/playlists/SaveToPlaylistDialog';
import PlaylistDetail from '@/features/playlists/PlaylistDetail';
import EmptyState from '@/components/ui/EmptyState';
import { formatAgo, formatTotal } from '@/lib/format';
import { PlaylistIcon, PlusIcon, PlayIcon } from '@/components/icons';

/** The Playlists tab of the Library: your playlists as a grid, or one playlist when it's open. */
export default function PlaylistsPanel() {
  const { openPlaylistId } = useUi();
  return openPlaylistId ? <PlaylistDetail id={openPlaylistId} /> : <PlaylistGrid />;
}

function PlaylistGrid() {
  const lists = usePlaylistSummaries();
  const { openPlaylist } = useUi();
  const { create } = usePlaylistActions();
  const [naming, setNaming] = useState(false);

  if (lists === null) return <div className="grid grid-cols-2 gap-4 @2xl/stage:grid-cols-3 @5xl/stage:grid-cols-4" aria-hidden="true">{[0, 1, 2].map((i) => <div key={i} className="skeleton aspect-video" />)}</div>;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3 px-1">
        <span className="text-xs text-ink-muted">{lists.length} playlist{lists.length === 1 ? '' : 's'} · on this device</span>
        {!naming ? <button type="button" className="btn btn-primary" onClick={() => setNaming(true)}><PlusIcon size={16} strokeWidth={2.2} />New playlist</button> : null}
      </div>
      {naming ? (
        <div className="max-w-md">
          <NewPlaylistForm onCancel={() => setNaming(false)} onCreate={async (name) => { await create(name, [], { open: true }); setNaming(false); }} />
        </div>
      ) : null}

      {lists.length === 0 && !naming ? (
        <div className="rounded-2xl border border-dashed border-line-strong">
          <EmptyState
            icon={PlaylistIcon}
            title="No playlists yet"
            hint="Make one here, or press Save under any video (Shift + S) to start one."
            action={<button type="button" className="btn" onClick={() => setNaming(true)}><PlusIcon size={16} />New playlist</button>}
          />
        </div>
      ) : (
        <ul className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-5 p-0 @2xl/stage:grid-cols-3 @5xl/stage:grid-cols-4">
          {lists.map((p) => (
            <li key={p.id}>
              <button type="button" className="pl-card w-full" onClick={() => openPlaylist(p.id)} aria-label={`Open playlist ${p.name}`}>
                <span className="pl-cover">
                  <span className="pl-cover-main">
                    {p.thumbs[0]?.url ? <img src={p.thumbs[0].url} alt="" loading="lazy" /> : <PlaylistIcon size={30} />}
                  </span>
                  <span className="pl-count"><PlayIcon size={11} />{p.count}</span>
                </span>
                <span className="flex min-w-0 flex-col gap-0.5 px-0.5">
                  <span className="truncate text-sm font-semibold text-ink">{p.name}</span>
                  <span className="truncate text-xs text-ink-muted">
                    {p.count} video{p.count === 1 ? '' : 's'}{p.totalSec ? ` · ${formatTotal(p.totalSec)}` : ''} · updated {formatAgo(p.updatedAt)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
