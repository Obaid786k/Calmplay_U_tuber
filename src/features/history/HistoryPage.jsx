import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useHistory } from '@/features/history/useHistory';
import HistoryCard from '@/features/history/HistoryCard';
import { historyRowToVideo } from '@/features/history/historyRepo';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useQueue } from '@/features/queue/useQueue';
import { useSetting } from '@/features/settings/settingsRepo';
import { useUi } from '@/features/ui/UiProvider';
import { dayGroup, formatWhen } from '@/lib/format';
import EmptyState, { RowSkeletons } from '@/components/ui/EmptyState';
import { useSelection, rowSelection } from '@/features/selection/useSelection';
import SelectionBar, { SelectButton } from '@/features/selection/SelectionBar';
import { usePlaylistActions } from '@/features/playlists/usePlaylists';
import { SearchIcon, HistoryIcon, DeleteIcon, CloseIcon, PlayIcon, PlusIcon, BookmarkIcon } from '@/components/icons';

const ORDER = ['Today', 'Yesterday', 'This week', 'Earlier'];
const WEEK_MS = 7 * 86_400_000;
const ROWS = 24; // rows on the page at first, and added each time you come near the end

/**
 * The History tab of the Library page (the video keeps playing in the floating mini player).
 * Layout follows the space of the middle column (container queries on <main>, "stage"):
 *   wide  — the list on the left, a sticky tools column on the right (search, stats, controls)
 *   narrow — tools on top, list below
 */
export default function HistoryPanel() {
  const { rows, loading, remove, removeMany, clear } = useHistory();
  const { current, status, playNow } = usePlayer();
  const { add } = useQueue();
  const { openSave } = useUi();
  const { playVideos, queueVideos } = usePlaylistActions();
  const [enabled, setEnabled] = useSetting('historyEnabled');
  const [filter, setFilter] = useState('');
  const query = useDeferredValue(filter); // typing never waits for the list

  const groups = useMemo(() => {
    const f = query.trim().toLowerCase();
    const list = f ? rows.filter((r) => `${r.title} ${r.channelTitle}`.toLowerCase().includes(f)) : rows;
    const now = new Date();
    const map = new Map();
    for (const r of list) {
      const g = dayGroup(r.playedAt, now);
      if (!map.has(g)) map.set(g, []);
      map.get(g).push(r);
    }
    return ORDER.filter((g) => map.has(g)).map((g) => ({ label: g, items: map.get(g) }));
  }, [rows, query]);

  const stats = useMemo(() => {
    const since = Date.now() - WEEK_MS;
    let plays = 0;
    let week = 0;
    let top = null;
    for (const r of rows) {
      const n = r.playCount ?? 1;
      plays += n;
      if (r.playedAt >= since) week += 1;
      if (!top || n > (top.playCount ?? 1)) top = r;
    }
    return { videos: rows.length, plays, week, top: top && (top.playCount ?? 1) > 1 ? top : null };
  }, [rows]);

  const playing = status === 'playing';
  // Everything that matches (counts, "Select all"); on the page only as many rows as you've scrolled to.
  const shownIds = useMemo(() => groups.flatMap((g) => g.items.map((r) => r.videoId)), [groups]);
  const { count, moreRef } = useRowsAsYouScroll(shownIds.length, query);
  const visible = useMemo(() => {
    let left = count;
    return groups.map((g) => { const items = g.items.slice(0, left); left -= items.length; return { ...g, items, total: g.items.length }; }).filter((g) => g.items.length);
  }, [groups, count]);
  const sel = useSelection(shownIds);
  const picked = () => shownIds.filter((id) => sel.isSelected(id)).map((id) => historyRowToVideo(rows.find((r) => r.videoId === id)));
  const done = (fn) => async () => { const v = picked(); sel.stop(); await fn(v); };

  return (
      <div className="grid grid-cols-1 gap-5 @4xl/stage:grid-cols-[minmax(0,1fr)_300px] @4xl/stage:items-start @4xl/stage:gap-6">
        {/*
          ---------- tools ----------
          Wide: one sticky column on the right. Narrow: the wrapper "dissolves" (display: contents)
          so search + stats sit above the list and the rarely used controls go below it.
        */}
        <div className="contents @4xl/stage:sticky @4xl/stage:top-0 @4xl/stage:col-start-2 @4xl/stage:row-start-1 @4xl/stage:flex @4xl/stage:flex-col @4xl/stage:gap-3">
        <div className="order-1 flex flex-col gap-3">
          <label className="field flex h-11 items-center gap-2.5 rounded-xl border border-line bg-surface px-3.5 text-ink-muted">
            <SearchIcon size={16} />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label="Search history"
              placeholder="Search history"
              className="min-w-0 flex-1 border-0 bg-transparent text-sm text-ink outline-none"
            />
            {filter ? (
              <button type="button" className="ib ib-ghost ib-sm" onClick={() => setFilter('')} aria-label="Clear search"><CloseIcon size={13} strokeWidth={2} /></button>
            ) : null}
          </label>

          <div className="grid grid-cols-3 gap-2">
            <Stat value={stats.videos} label="Videos" />
            <Stat value={stats.plays} label="Plays" />
            <Stat value={stats.week} label="This week" />
          </div>
          {stats.top ? (
            <button
              type="button"
              onClick={() => playNow(historyRowToVideo(stats.top))}
              title="Play it again"
              className="row flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-left"
            >
              <span className="min-w-0">
                <span className="block text-[11px] font-bold uppercase tracking-[.06em] text-ink-muted">Most played</span>
                <span className="block truncate text-[13px] font-semibold text-ink">{stats.top.title}</span>
              </span>
              <span className="badge badge-count shrink-0">{stats.top.playCount}×</span>
            </button>
          ) : null}
        </div>

          <div className="order-3 overflow-hidden rounded-xl border border-line bg-surface">
            <button
              type="button"
              role="switch"
              aria-checked={!!enabled}
              onClick={() => setEnabled(!enabled)}
              className="row flex w-full items-center justify-between gap-3 bg-transparent px-3.5 py-3 text-left"
            >
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold text-ink">Save watch history</span>
                <span className="block text-xs text-ink-muted">{enabled ? 'Kept on this device until you delete it' : 'Paused — new videos are not saved'}</span>
              </span>
              <span className="switch"><span /></span>
            </button>
            <div className="border-t border-line p-2.5">
              <button type="button" className="btn w-full" onClick={clear} disabled={!rows.length}>
                <DeleteIcon size={16} />Clear all history
              </button>
            </div>
          </div>
        </div>

        {/* ---------- the list ---------- */}
        <div className="order-2 flex min-w-0 flex-col gap-5 @4xl/stage:col-start-1 @4xl/stage:row-start-1">
          {shownIds.length ? (
            sel.selecting ? (
              <div className="sticky top-0 z-2 -mb-2 bg-bg/95 py-1 backdrop-blur-sm">
                <SelectionBar
                  sel={sel}
                  total={shownIds.length}
                  actions={[
                    { label: 'Play selected', Icon: PlayIcon, onClick: done((v) => playVideos(v)) },
                    { label: 'Add to queue', Icon: PlusIcon, onClick: done(queueVideos) },
                    { label: 'Save to playlist', Icon: BookmarkIcon, onClick: done(openSave) },
                    { label: 'Remove from history', Icon: DeleteIcon, danger: true, onClick: done((v) => removeMany(v.map((x) => x.id))) },
                  ]}
                />
              </div>
            ) : (
              <div className="-mb-3 flex items-center justify-between gap-2 px-1">
                <span className="text-xs text-ink-muted">{shownIds.length} video{shownIds.length === 1 ? '' : 's'}{filter ? ' found' : ''}</span>
                <SelectButton sel={sel} />
              </div>
            )
          ) : null}
          {loading ? <RowSkeletons count={6} /> : groups.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line-strong">
              <EmptyState
                icon={HistoryIcon}
                title={filter ? 'Nothing matches' : 'Nothing played yet'}
                hint={filter ? 'Try another word.' : 'Videos you watch show up here and stay until you delete them.'}
              />
            </div>
          ) : visible.map((g) => (
            <section key={g.label} aria-labelledby={`history-${g.label}`} className="flex flex-col gap-1">
              <h2
                id={`history-${g.label}`}
                className="sticky top-0 z-1 -mx-1 m-0 flex items-baseline gap-2 bg-bg/95 px-1 py-2 text-sm font-bold backdrop-blur-sm"
              >
                {g.label}
                <span className="text-xs font-semibold text-ink-muted">{g.total}</span>
              </h2>
              {g.items.map((r) => (
                <HistoryCard
                  key={r.videoId}
                  row={r}
                  when={formatWhen(r.playedAt, g.label)}
                  isCurrent={current?.id === r.videoId}
                  playing={playing}
                  onPlay={playNow}
                  onAdd={(video) => add([video])}
                  onSave={(video) => openSave([video])}
                  onRemove={remove}
                  selection={rowSelection(sel, r.videoId)}
                />
              ))}
            </section>
          ))}
          {!loading && count < shownIds.length ? <div ref={moreRef} data-more-rows><RowSkeletons count={3} /></div> : null}
        </div>
      </div>
  );
}

let keptRows = ROWS; // coming back to the page: as long as you left it

/**
 * A long list, a page of rows at a time: the next ones render when the placeholders at the end come
 * within ~800px of the screen. (All at once, 500 rows froze a phone for over a second — and again
 * on every letter typed in the search.) A new search starts from the first rows.
 */
function useRowsAsYouScroll(total, query) {
  const [state, setState] = useState(() => ({ query, count: keptRows }));
  const count = state.query === query ? state.count : ROWS;
  const moreRef = useRef(null);
  useEffect(() => { if (!query) keptRows = Math.min(count, 400); }, [query, count]);
  useEffect(() => {
    const el = moreRef.current;
    if (count >= total || !el) return undefined;
    if (!('IntersectionObserver' in window)) { setState({ query, count: total }); return undefined; }
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) setState({ query, count: count + ROWS });
    }, { rootMargin: '0px 0px 800px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [count, total, query]);
  return { count, moreRef };
}

function Stat({ value, label }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-2.5">
      <div className="text-lg font-bold leading-tight text-ink tabular-nums">{value}</div>
      <div className="text-[11px] font-semibold uppercase tracking-[.05em] text-ink-muted">{label}</div>
    </div>
  );
}
