import { useEffect, useMemo, useState } from 'react';
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useUi } from '@/features/ui/UiProvider';
import { usePlayer } from '@/features/player/PlayerProvider';
import { usePlaylist, usePlaylistActions } from '@/features/playlists/usePlaylists';
import { playlistRepo, itemToVideo, cleanName } from '@/features/playlists/playlistRepo';
import { useSelection, rowSelection } from '@/features/selection/useSelection';
import SelectionBar, { SelectButton } from '@/features/selection/SelectionBar';
import VideoRow from '@/components/ui/VideoRow';
import Dialog from '@/components/ui/Dialog';
import EmptyState, { RowSkeletons } from '@/components/ui/EmptyState';
import { formatAgo, formatTotal } from '@/lib/format';
import {
  BackIcon, PlayIcon, ShuffleIcon, PlusIcon, EditIcon, DeleteIcon, DragIcon, BookmarkIcon, PlaylistIcon, BarsIcon, CloseIcon,
} from '@/components/icons';

/**
 * One playlist, YouTube style: the cover and the actions on the left (on top when narrow), the
 * videos on the right — drag to reorder, select several, play from any video onwards.
 */
export default function PlaylistDetail({ id }) {
  const data = usePlaylist(id);
  const { closePlaylist, openSave } = useUi();
  const { current, status } = usePlayer();
  const { playVideos, queueVideos, removeFrom, remove, rename } = usePlaylistActions();
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Gone (deleted here or in another tab): back to the grid.
  useEffect(() => { if (data === null) closePlaylist(); }, [data, closePlaylist]);

  const items = useMemo(() => data?.items ?? [], [data]);
  const [pendingOrder, setPendingOrder] = useState(null);
  useEffect(() => { setPendingOrder(null); }, [items]);
  const shown = useMemo(() => {
    if (!pendingOrder) return items;
    const byId = new Map(items.map((r) => [r.id, r]));
    const list = pendingOrder.map((i) => byId.get(i)).filter(Boolean);
    return list.length === items.length ? list : items;
  }, [items, pendingOrder]);
  const sel = useSelection(shown.map((r) => r.id));
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  if (!data) return <RowSkeletons count={6} />;
  const { playlist } = data;
  const videos = shown.map(itemToVideo);
  const totalSec = shown.reduce((s, i) => s + (i.durationSec || 0), 0);
  const cover = shown[0]?.thumbnailUrl;
  const picked = () => shown.filter((r) => sel.isSelected(r.id));
  const done = (fn) => async () => { const rows = picked(); sel.stop(); await fn(rows); };

  function onDragEnd({ active, over }) {
    if (!over || active.id === over.id) return;
    const ids = shown.map((r) => r.id);
    const next = arrayMove(ids, ids.indexOf(active.id), ids.indexOf(over.id));
    setPendingOrder(next);
    playlistRepo.reorder(id, next).catch(() => setPendingOrder(null));
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <button type="button" className="btn btn-ghost -ml-2 h-8 px-2 text-[13px]" onClick={closePlaylist}><BackIcon size={16} />All playlists</button>
      </div>

      <div className="grid gap-6 @4xl/stage:grid-cols-[340px_minmax(0,1fr)] @4xl/stage:items-start">
        {/* ---------- cover, name, actions ---------- */}
        <section aria-labelledby="playlist-title" className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 @4xl/stage:sticky @4xl/stage:top-0">
          <div className="pl-hero-art">
            {cover ? <img src={cover} alt="" /> : <span className="flex h-full w-full items-center justify-center text-ink-muted"><PlaylistIcon size={40} /></span>}
          </div>
          {renaming ? (
            <RenameForm
              name={playlist.name}
              onCancel={() => setRenaming(false)}
              onSave={async (n) => { await rename(id, n); setRenaming(false); }}
            />
          ) : (
            <div className="flex items-start gap-2">
              <h2 id="playlist-title" className="m-0 min-w-0 flex-1 break-words text-xl font-bold leading-tight tracking-[-0.01em]">{playlist.name}</h2>
              <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '32px' }} onClick={() => setRenaming(true)} aria-label="Rename playlist" title="Rename"><EditIcon size={16} /></button>
            </div>
          )}
          <p className="m-0 -mt-2 text-[13px] text-ink-muted">
            {shown.length} video{shown.length === 1 ? '' : 's'}{totalSec ? ` · ${formatTotal(totalSec)}` : ''} · updated {formatAgo(playlist.updatedAt)}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn btn-primary" onClick={() => playVideos(videos)} disabled={!videos.length}><PlayIcon size={16} />Play all</button>
            <button type="button" className="btn" onClick={() => playVideos(videos, { shuffle: true })} disabled={videos.length < 2}><ShuffleIcon size={16} />Shuffle</button>
          </div>
          <div className="flex items-center gap-1 border-t border-line pt-3">
            <button type="button" className="btn btn-ghost h-9 flex-1 px-2 text-[13px]" onClick={() => queueVideos(videos)} disabled={!videos.length}><PlusIcon size={16} />Add to queue</button>
            <button type="button" className="ib ib-danger" style={{ '--size': '36px' }} onClick={() => setConfirmDelete(true)} aria-label="Delete playlist" title="Delete playlist"><DeleteIcon size={16} /></button>
          </div>
        </section>

        {/* ---------- the videos ---------- */}
        <div className="flex min-w-0 flex-col gap-2">
          {shown.length ? (
            sel.selecting ? (
              <div className="sticky top-0 z-2 bg-bg/95 py-1 backdrop-blur-sm">
                <SelectionBar
                  sel={sel}
                  total={shown.length}
                  actions={[
                    { label: 'Play selected', Icon: PlayIcon, onClick: done((rows) => playVideos(rows.map(itemToVideo))) },
                    { label: 'Add to queue', Icon: PlusIcon, onClick: done((rows) => queueVideos(rows.map(itemToVideo))) },
                    { label: 'Save to another playlist', Icon: BookmarkIcon, onClick: done((rows) => openSave(rows.map(itemToVideo))) },
                    { label: 'Remove from playlist', Icon: DeleteIcon, danger: true, onClick: done((rows) => removeFrom(id, rows.map((r) => r.videoId), playlist.name)) },
                  ]}
                />
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-xs text-ink-muted">Drag to reorder · click a thumbnail to play from there</span>
                <SelectButton sel={sel} />
              </div>
            )
          ) : null}

          {shown.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line-strong">
              <EmptyState icon={BookmarkIcon} title="This playlist is empty" hint="Press Save under a video (Shift + S), or select videos in History or the queue and save them here." />
            </div>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={shown.map((r) => r.id)} strategy={verticalListSortingStrategy}>
                <ol className="m-0 flex list-none flex-col gap-0.5 p-0">
                  {shown.map((row, i) => (
                    <SortableItem
                      key={row.id}
                      row={row}
                      index={i}
                      isCurrent={current?.id === row.videoId}
                      playing={status === 'playing'}
                      selection={rowSelection(sel, row.id)}
                      onPlay={() => playVideos(videos.slice(i))}
                      onSave={() => openSave([itemToVideo(row)])}
                      onRemove={() => removeFrom(id, [row.videoId], playlist.name)}
                    />
                  ))}
                </ol>
              </SortableContext>
            </DndContext>
          )}
        </div>
      </div>

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete ${playlist.name}?`}
        labelledBy="delete-playlist-title"
        footer={(<><button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(false)}>Cancel</button><button type="button" className="btn btn-danger" onClick={() => { setConfirmDelete(false); remove(id); }}>Delete playlist</button></>)}
      >
        The playlist and its list of {shown.length} video{shown.length === 1 ? '' : 's'} go. Your history and queue stay. You can undo right after.
      </Dialog>
    </div>
  );
}

function SortableItem({ row, index, isCurrent, playing, selection, onPlay, onSave, onRemove }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: row.id, disabled: !!selection });
  const video = itemToVideo(row);
  const blocked = row.embeddable === false || row.liveStatus === 'upcoming';
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 5 : undefined, position: 'relative' }}
      className={isDragging ? 'rounded-xl bg-surface-raised shadow-float' : ''}
    >
      <VideoRow
        video={video}
        onPlay={blocked ? undefined : onPlay}
        playLabel="Play from here"
        dimmed={blocked}
        selection={selection}
        className={isCurrent ? 'bg-secondary-soft/60' : ''}
        badge={isCurrent ? <span className="badge badge-playing">{playing ? <BarsIcon size={11} /> : null}{playing ? 'Playing' : 'Now'}</span> : null}
        meta={blocked && row.embeddable === false ? 'Plays only on YouTube' : row.channelTitle}
        handle={(
          <span className="flex w-9 shrink-0 items-center">
            <span className="w-4 text-center text-xs tabular-nums text-ink-muted">{index + 1}</span>
            <button
              type="button"
              ref={setActivatorNodeRef}
              {...attributes}
              {...listeners}
              aria-label={`Reorder ${row.title}`}
              className="reorder-handle flex h-8 w-4 shrink-0 cursor-grab touch-none items-center justify-center border-0 bg-transparent p-0 text-ink-muted active:cursor-grabbing"
            >
              <DragIcon size={14} />
            </button>
          </span>
        )}
        actions={(
          <>
            <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '34px' }} onClick={onSave} aria-label={`Save to playlist: ${row.title}`} title="Save to another playlist"><BookmarkIcon size={16} /></button>
            <button type="button" className="ib ib-danger" style={{ '--size': '34px' }} onClick={onRemove} aria-label={`Remove from playlist: ${row.title}`} title="Remove from playlist"><DeleteIcon size={16} /></button>
          </>
        )}
      />
    </li>
  );
}

function RenameForm({ name, onSave, onCancel }) {
  const [value, setValue] = useState(name);
  return (
    <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (cleanName(value)) onSave(value); }}>
      <input
        autoFocus
        value={value}
        maxLength={80}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); } }}
        aria-label="Playlist name"
        className="text-input"
      />
      <button type="submit" className="btn btn-primary" disabled={!cleanName(value)}>Save</button>
      <button type="button" className="ib ib-ghost" style={{ '--size': '34px' }} onClick={onCancel} aria-label="Cancel"><CloseIcon size={14} strokeWidth={2} /></button>
    </form>
  );
}
