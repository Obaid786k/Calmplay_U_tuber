import { useEffect, useMemo, useRef, useState } from 'react';
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useQueue } from '@/features/queue/useQueue';
import { queueRepo, rowToVideo } from '@/features/queue/queueRepo';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useSetting } from '@/features/settings/settingsRepo';
import { useUi } from '@/features/ui/UiProvider';
import { useAddLinks } from '@/features/link-input/useAddLinks';
import { fetchVideoDetails } from '@/lib/videoDetails';
import { formatTotal } from '@/lib/format';
import VideoRow from '@/components/ui/VideoRow';
import EmptyState, { RowSkeletons } from '@/components/ui/EmptyState';
import { useSelection, rowSelection } from '@/features/selection/useSelection';
import SelectionBar, { SelectButton } from '@/features/selection/SelectionBar';
import { ShuffleIcon, LoopIcon, PlusIcon, DeleteIcon, DragIcon, CloseIcon, AddSquareIcon, BarsIcon, BookmarkIcon, PlaylistAddIcon } from '@/components/icons';

export default function QueueView() {
  const { rows, loading, totalSec, remove, removeMany, reorder, shuffle } = useQueue();
  const { playFromQueue, queueRow, status } = usePlayer();
  const [loop, setLoop] = useSetting('loopQueue');
  const { addOpen, setAddOpen, openSave } = useUi();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useResolveUnresolved(rows);
  const fresh = useFreshRows(rows, loading);

  // Show the dropped order straight away; the database write lands a moment later.
  // Without this the row jumps back to its old place for a frame after every drag.
  const [pendingOrder, setPendingOrder] = useState(null);
  useEffect(() => { setPendingOrder(null); }, [rows]);
  const shown = useMemo(() => {
    if (!pendingOrder) return rows;
    const byId = new Map(rows.map((r) => [r.id, r]));
    const list = pendingOrder.map((id) => byId.get(id)).filter(Boolean);
    return list.length === rows.length ? list : rows;
  }, [rows, pendingOrder]);

  // Same rule as the player: the next video is the row AFTER the place of the one playing
  // (wrapping to the top); with nothing from the queue playing, the top row. Loop queue also
  // keeps the playing row in the list — mark it "Playing".
  const currentIndex = queueRow ? shown.findIndex((r) => r.id === queueRow.id) : -1;
  const fromPosition = currentIndex >= 0 ? shown[currentIndex].position : queueRow?.position;
  const afterIndex = fromPosition == null ? 0 : shown.findIndex((r) => r.position > fromPosition);
  const nextIndex = afterIndex >= 0 ? afterIndex : 0;
  const sel = useSelection(shown.map((r) => r.id));
  const picked = () => shown.filter((r) => sel.isSelected(r.id));
  const done = (fn) => () => { const list = picked(); sel.stop(); fn(list); };

  function onDragEnd({ active, over }) {
    if (!over || active.id === over.id) return;
    const ids = shown.map((r) => r.id);
    const next = arrayMove(ids, ids.indexOf(active.id), ids.indexOf(over.id));
    setPendingOrder(next);
    reorder(next).catch(() => setPendingOrder(null));
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {sel.selecting ? (
        <SelectionBar
          sel={sel}
          total={shown.length}
          compact
          actions={[
            { label: 'Save to playlist', Icon: BookmarkIcon, onClick: done((list) => openSave(list.map(rowToVideo))) },
            { label: 'Remove from queue', Icon: DeleteIcon, danger: true, onClick: done((list) => removeMany(list.map((r) => r.id))) },
          ]}
        />
      ) : (
      <div className="flex items-center justify-between gap-2 px-1">
        <div>
          <h2 className="m-0 text-[15px] font-bold">Your queue</h2>
          <div className="text-xs text-ink-muted">
            {rows.length} video{rows.length === 1 ? '' : 's'}{totalSec ? ` · ${formatTotal(totalSec)} left` : ''}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {/* Queue order tools as one group: Shuffle (action) · Loop (toggle: grey off / solid on).
              Autoplay lives in Settings → Playback (and the A key). + is the main action. */}
          <div role="group" aria-label="Queue order" className="flex items-center gap-0.5 rounded-xl border border-line bg-surface p-0.75">
            <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '32px' }} onClick={shuffle} disabled={rows.length < 2} aria-label="Shuffle queue" title="Shuffle queue  S">
              <ShuffleIcon size={16} />
            </button>
            <button type="button" className="ib ib-ghost" style={{ '--size': '32px' }} onClick={() => setLoop(!loop)} aria-pressed={!!loop} aria-label="Loop queue" title={`Loop queue: ${loop ? 'on' : 'off'}`}>
              <LoopIcon size={16} />
            </button>
            <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-line" />
            <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '32px' }} onClick={() => openSave(shown.map(rowToVideo))} disabled={!rows.length} aria-label="Save queue as a playlist" title="Save queue as a playlist">
              <PlaylistAddIcon size={16} />
            </button>
            <SelectButton sel={sel} disabled={!rows.length} />
          </div>
          <button type="button" className="ib ib-primary" onClick={() => setAddOpen(!addOpen)} aria-expanded={addOpen} aria-label="Add videos to queue" title="Add videos">
            <PlusIcon size={16} strokeWidth={2.2} />
          </button>
        </div>
      </div>
      )}

      {addOpen ? <AddPopover onClose={() => setAddOpen(false)} /> : null}

      <div className="scroll-y -mx-1 min-h-0 flex-1 px-1">
        {loading ? <RowSkeletons /> : rows.length === 0 ? (
          <EmptyState icon={AddSquareIcon} title="Your queue is empty" hint="Paste a link at the top, or press + to add several at once." />
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={shown.map((r) => r.id)} strategy={verticalListSortingStrategy}>
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                {shown.map((row, i) => (
                  <SortableRow
                    key={row.id}
                    row={row}
                    isCurrent={i === currentIndex}
                    fresh={fresh.has(row.id)}
                    playing={status === 'playing'}
                    isNext={i === nextIndex && i !== currentIndex}
                    selection={rowSelection(sel, row.id)}
                    onPlay={() => playFromQueue(row.id)}
                    onRemove={() => remove(row.id)}
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        )}
      </div>
    </div>
  );
}

/**
 * Rows that just arrived (added from anywhere: search, suggestions, History, a link…): the list
 * scrolls to show the first of them if it's out of sight, and they glow for a moment — so an add
 * is always seen landing where the setting put it (the top, by default).
 */
function useFreshRows(rows, loading) {
  const known = useRef(null);
  const [fresh, setFresh] = useState(() => new Set());
  useEffect(() => {
    if (loading) return undefined;
    const ids = rows.map((r) => r.id);
    const before = known.current;
    known.current = new Set(ids);
    if (!before) return undefined; // first load: nothing is "new"
    const added = ids.filter((id) => !before.has(id));
    if (!added.length) return undefined;
    setFresh(new Set(added));
    const raf = requestAnimationFrame(() => {
      const el = document.querySelector(`[data-queue-row="${added[0]}"]`);
      const box = el?.closest('.scroll-y');
      if (!box || !box.clientHeight) return; // the queue isn't on screen
      const r = el.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      const reduce = document.documentElement.dataset.motion === 'reduce' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const by = r.top < b.top ? r.top - b.top - 8 : r.bottom > b.bottom ? r.bottom - b.bottom + 8 : 0;
      if (by) box.scrollBy({ top: by, behavior: reduce ? 'auto' : 'smooth' });
    });
    const t = setTimeout(() => setFresh(new Set()), 1600);
    return () => { cancelAnimationFrame(raf); clearTimeout(t); };
  }, [rows, loading]);
  return fresh;
}

function SortableRow({ row, isCurrent, fresh, playing, isNext, selection, onPlay, onRemove }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: row.id, disabled: !!selection });
  const video = rowToVideo(row);
  const blocked = row.embeddable === false || row.liveStatus === 'upcoming';
  return (
    <li
      ref={setNodeRef}
      data-queue-row={row.id}
      style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 5 : undefined, position: 'relative' }}
      className={isDragging ? 'rounded-xl bg-surface-raised shadow-float' : ''}
    >
      <VideoRow
        video={video}
        onPlay={blocked ? undefined : onPlay}
        dimmed={blocked}
        selection={selection}
        className={[isCurrent ? 'bg-secondary-soft/60' : '', fresh ? 'row-fresh' : ''].join(' ')}
        badge={isCurrent
          ? <span className="badge badge-playing">{playing ? <BarsIcon size={11} /> : null}{playing ? 'Playing' : 'Now'}</span>
          : isNext ? <span className="badge badge-next">Next</span>
            : row.liveStatus === 'upcoming' ? <span className="badge badge-live">Upcoming</span> : null}
        meta={blocked && row.embeddable === false ? 'Plays only on YouTube' : row.channelTitle}
        handle={(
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
        )}
        actions={(
          <button type="button" className="ib ib-danger" style={{ '--size': '34px' }} onClick={onRemove} aria-label={`Delete from queue: ${row.title}`} title="Delete">
            <DeleteIcon size={16} />
          </button>
        )}
      />
    </li>
  );
}

/** Small paste box that opens inside the panel (never over the video). */
function AddPopover({ onClose }) {
  const addLinks = useAddLinks();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    const r = await addLinks(text, 'queue');
    setBusy(false);
    if (r.ok) { setText(''); setError(''); onClose(); } else if (r.message) setError(r.message);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2.5 rounded-xl border border-line-strong bg-surface p-3 shadow-float">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-semibold">Add to queue</span>
        <button type="button" className="ib ib-ghost ib-sm" onClick={onClose} aria-label="Close"><CloseIcon size={14} strokeWidth={2} /></button>
      </div>
      <div className="flex gap-2">
        <input
          autoFocus
          value={text}
          onChange={(e) => { setText(e.target.value); setError(''); }}
          aria-label="YouTube links to add"
          placeholder="Paste one or more links"
          className="text-input"
          onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
        />
        <button type="submit" className="btn btn-primary" disabled={busy || !text.trim()}>Add</button>
      </div>
      <span className={`text-xs ${error ? 'text-warning' : 'text-ink-muted'}`} role={error ? 'alert' : undefined}>
        {error || 'Up to 25 links, or a playlist link · spaces or new lines between them'}
      </span>
    </form>
  );
}

// Videos being looked up right now: one request each, however often the queue re-renders.
const lookingUp = new Set();

/**
 * Rows added without details (offline, or no API: e.g. a playlist link) get their real titles.
 * Without an API they come one by one (YouTube oEmbed), so each row fills in as soon as its title
 * is known; the next ones are asked for as rows fill in.
 */
function useResolveUnresolved(rows) {
  const ids = rows.filter((r) => r.unresolved && !lookingUp.has(r.videoId)).map((r) => r.videoId).slice(0, 50);
  const key = ids.join(',');
  useEffect(() => {
    if (!key) return undefined;
    // Titles arriving one by one are written together (~3 times a second), not one database write
    // and one re-render of the whole queue per title — that made the queue heavy on phones.
    let pending = [];
    let timer = 0;
    const sent = new Set();
    const flush = () => {
      clearTimeout(timer);
      timer = 0;
      const items = pending;
      pending = [];
      return items.length ? queueRepo.applyDetails(Object.fromEntries(items.map((v) => [v.id, v]))) : null;
    };
    const apply = (items) => {
      for (const v of items) if (!sent.has(v.id)) { sent.add(v.id); pending.push(v); }
      if (!timer && pending.length) timer = setTimeout(flush, 300);
    };
    const run = async () => {
      const list = key.split(',').filter((id) => !lookingUp.has(id));
      if (!list.length) return;
      list.forEach((id) => lookingUp.add(id));
      try {
        const res = await fetchVideoDetails(list, { onItems: apply });
        apply(res.items); // the API's answer (oEmbed ones are in already)
      } catch { /* still offline; try again on "online" */ } finally {
        try { await flush(); } catch { /* the next look-up tries again */ }
        list.forEach((id) => lookingUp.delete(id)); // only once written: no second request for them
      }
    };
    run();
    window.addEventListener('online', run);
    return () => { window.removeEventListener('online', run); };
  }, [key]);
}
