import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { useUi } from '@/features/ui/UiProvider';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useSettings, settingsRepo } from '@/features/settings/settingsRepo';
import { historyRowToVideo } from '@/features/history/historyRepo';
import { RANGES, buildStats, formatWatch, minuteTicks, tickLabel } from '@/features/stats/stats';
import { thumbnailUrl } from '@/lib/youtubeUrl';
import Thumbnail from '@/components/ui/Thumbnail';
import EmptyState, { RowSkeletons } from '@/components/ui/EmptyState';
import { BackIcon, ChartIcon, InfoIcon } from '@/components/icons';

/**
 * Stats: how much you watched (per day, or per week over 90 days), your top channels and the
 * videos you played most — from the watch log (features/stats/watchLog.js), on this device only.
 * One range filter scopes everything below it.
 */
export default function StatsPage() {
  const { closePage } = useUi();
  const { playNow } = usePlayer();
  const { settings } = useSettings();
  const [rangeId, setRangeId] = useState('7d');
  const range = RANGES.find((r) => r.id === rangeId) ?? RANGES[0];

  const data = useLiveQuery(async () => {
    const [rows, history, items, notes] = await Promise.all([db.watch.toArray(), db.history.toArray(), db.playlistItems.toArray(), db.notes.toArray()]);
    return { rows, history, items, notes };
  }, [], null);

  const stats = useMemo(() => {
    if (!data) return null;
    const videos = new Map();
    const channels = new Map();
    // Titles and channel names come from what you keep (history first: it's the freshest).
    for (const n of data.notes) if (!n.unresolved && n.title !== 'YouTube video') videos.set(n.videoId, { id: n.videoId, title: n.title, channelId: n.channelId, channelTitle: n.channelTitle, thumbnailUrl: n.thumbnailUrl, durationSec: n.durationSec });
    for (const i of data.items) if (!i.unresolved && i.title !== 'YouTube video') videos.set(i.videoId, { id: i.videoId, title: i.title, channelId: i.channelId, channelTitle: i.channelTitle, thumbnailUrl: i.thumbnailUrl, durationSec: i.durationSec });
    for (const h of data.history) if (!h.detailsExpired && h.title !== 'YouTube video') videos.set(h.videoId, historyRowToVideo(h));
    for (const v of videos.values()) if (v.channelId && v.channelTitle && !channels.has(v.channelId)) channels.set(v.channelId, v.channelTitle);
    return buildStats({ rows: data.rows, range, lookup: { video: (id) => videos.get(id), channel: (id) => channels.get(id) } });
  }, [data, range]);

  const off = settings.statsEnabled === false || settings.historyEnabled === false;
  const empty = data && !data.rows.length;
  const since = stats?.since ? new Date(`${stats.since}T00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : null;

  return (
    <section aria-labelledby="stats-title" className="page-in mx-auto flex w-full max-w-300 flex-col gap-5">
      <header className="page-head flex flex-wrap items-center gap-x-3 gap-y-3">
        <button type="button" className="page-back ib ib-ghost" onClick={closePage} aria-label="Back to player" title="Back to player  Esc">
          <BackIcon size={18} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 id="stats-title" className="m-0 text-xl font-bold leading-tight tracking-[-0.01em] @xl/stage:text-2xl">Stats</h1>
          <p className="m-0 text-[13px] text-ink-muted">Your watching, on this device only{since ? ` · counting since ${since}` : ''}</p>
        </div>
        {!empty ? (
          <div role="radiogroup" aria-label="Time range" className="seg w-full grid-cols-3 @xl/stage:w-80">
            {RANGES.map((r) => (
              <button key={r.id} type="button" role="radio" aria-checked={r.id === rangeId} onClick={() => setRangeId(r.id)}>{r.label}</button>
            ))}
          </div>
        ) : null}
      </header>

      {off ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-[13px]" role="status">
          <span className="text-ink-muted"><InfoIcon size={18} /></span>
          <span className="min-w-0 flex-1 text-ink-2">
            {settings.historyEnabled === false
              ? 'Watch history is off, so watch time isn’t being counted.'
              : 'Counting watch time is off. What was counted before stays here.'}
          </span>
          {settings.historyEnabled !== false ? (
            <button type="button" className="btn h-9" onClick={() => settingsRepo.set('statsEnabled', true)}>Turn on</button>
          ) : null}
        </div>
      ) : null}

      {!data ? <RowSkeletons count={6} /> : empty ? (
        <EmptyState
          icon={ChartIcon}
          title="No watch time yet"
          hint="Calmplay counts the time a video actually plays — from now on, on this device. Play something and come back."
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 @3xl/stage:grid-cols-4" aria-label="Summary" role="group">
            <StatTile label="Watch time" value={formatWatch(stats.total)} sub={changeText(stats.change, range)} />
            <StatTile label="Videos" value={stats.videos.toLocaleString()} sub={`${stats.plays.toLocaleString()} play${stats.plays === 1 ? '' : 's'}`} />
            <StatTile label="Daily average" value={formatWatch(stats.average)} sub={`${stats.activeDays} active day${stats.activeDays === 1 ? '' : 's'}`} />
            <StatTile label="Streak" value={`${stats.streak} day${stats.streak === 1 ? '' : 's'}`} sub={stats.streak ? 'In a row, a minute or more' : 'Watch a minute to start one'} />
          </div>

          <Card title={range.bucket === 'week' ? 'Watch time per week' : 'Watch time per day'} sub={`Last ${range.label}`} tableToggle>
            {(table) => (table ? <WatchTable bars={stats.bars} week={range.bucket === 'week'} /> : <ColumnChart bars={stats.bars} peak={stats.peak} range={range} />)}
          </Card>

          <div className="grid gap-4 @3xl/stage:grid-cols-2">
            <Card title="Top channels" sub="By watch time">
              {() => (stats.topChannels.length ? <ChannelBars channels={stats.topChannels} /> : <Nothing />)}
            </Card>
            <Card title="Most played" sub="By plays, then watch time">
              {() => (stats.topVideos.length ? <TopVideos videos={stats.topVideos} onPlay={playNow} /> : <Nothing />)}
            </Card>
          </div>
          <p className="m-0 text-center text-xs text-ink-muted">Only time a video is playing counts. Titles and channel names come from your history and playlists.</p>
        </>
      )}
    </section>
  );
}

function changeText(change, range) {
  if (change == null) return `First ${range.label} counted`;
  const pct = Math.round(Math.abs(change) * 100);
  if (pct === 0) return `Same as the ${range.label} before`;
  return `${change > 0 ? '▲' : '▼'} ${pct}% vs the ${range.label} before`;
}

/** label · value · one line under it. Proportional figures for the value (not tabular). */
function StatTile({ label, value, sub }) {
  return (
    <div className="stat-tile">
      <div className="text-[12.5px] font-semibold text-ink-muted">{label}</div>
      <div className="mt-1 text-[26px] font-bold leading-tight tracking-[-0.01em] text-ink">{value}</div>
      <div className="mt-1 truncate text-xs text-ink-muted" title={sub}>{sub}</div>
    </div>
  );
}

function Card({ title, sub, tableToggle = false, children }) {
  const [table, setTable] = useState(false);
  return (
    <section className="stat-card" aria-label={title}>
      <div className="mb-4 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-[15px] font-bold">{title}</h2>
          <div className="text-xs text-ink-muted">{sub}</div>
        </div>
        {tableToggle ? (
          <div role="radiogroup" aria-label="Show as" className="seg grid-cols-2">
            <button type="button" role="radio" aria-checked={!table} onClick={() => setTable(false)} className="px-3">Chart</button>
            <button type="button" role="radio" aria-checked={table} onClick={() => setTable(true)} className="px-3">Table</button>
          </div>
        ) : null}
      </div>
      {children(table)}
    </section>
  );
}

function Nothing() {
  return <p className="m-0 py-6 text-center text-[13px] text-ink-muted">Nothing in this range yet.</p>;
}

const dateOf = (day) => new Date(`${day}T00:00`);
const fmt = (day, opts) => dateOf(day).toLocaleDateString(undefined, opts);
function barName(b, week) {
  if (week) return `${fmt(b.day, { day: 'numeric', month: 'short' })} – ${fmt(b.to, { day: 'numeric', month: 'short' })}`;
  return fmt(b.day, { weekday: 'short', day: 'numeric', month: 'short' });
}
/** Axis labels: every day for a week, every 5th day for a month, every 2nd week for 90 days. */
function axisLabel(b, i, n, range) {
  if (range.bucket === 'week') return i % 2 === (n - 1) % 2 ? fmt(b.day, { day: 'numeric', month: 'short' }) : '';
  if (range.days <= 7) return i === n - 1 ? 'Today' : fmt(b.day, { weekday: 'short' });
  return (n - 1 - i) % 5 === 0 ? (i === n - 1 ? 'Today' : fmt(b.day, { day: 'numeric', month: 'short' })) : '';
}

/** One series: thin columns from one baseline, hairline grid, the peak labelled, a tooltip per column. */
function ColumnChart({ bars, peak, range }) {
  const [active, setActive] = useState(null);
  const { ticks, top } = minuteTicks(peak);
  const week = range.bucket === 'week';
  const peakIndex = peak > 0 ? bars.findIndex((b) => b.seconds === peak) : -1;
  const n = bars.length;
  const tip = active != null ? bars[active] : null;

  return (
    <div className="viz" onPointerLeave={() => setActive(null)}>
      <div className="viz-plot">
        {ticks.map((t) => (
          <div key={t} className="viz-grid" style={{ bottom: `${((t * 60) / top) * 100}%` }}>
            <span className="viz-tick">{tickLabel(t)}</span>
          </div>
        ))}
        <ol className="viz-bars" aria-label={`Watch time per ${week ? 'week' : 'day'}`}>
          {bars.map((b, i) => {
            const h = top ? (b.seconds / top) * 100 : 0;
            return (
              <li
                key={b.day}
                className="viz-slot"
                tabIndex={0}
                aria-label={`${barName(b, week)}: ${formatWatch(b.seconds)}`}
                data-active={active === i || undefined}
                onPointerEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              >
                {b.seconds > 0 ? <span className="viz-bar" style={{ height: `max(2px, ${h}%)` }} /> : null}
                {i === peakIndex && active == null ? (
                  <span className="viz-cap" style={{ bottom: `${h}%` }}>{formatWatch(b.seconds)}</span>
                ) : null}
              </li>
            );
          })}
        </ol>
        {tip ? (
          <div
            className="viz-tip"
            role="status"
            style={{ left: `${((active + 0.5) / n) * 100}%`, bottom: `${Math.min(100, top ? (tip.seconds / top) * 100 : 0)}%` }}
            data-edge={active < n * 0.15 ? 'start' : active > n * 0.85 ? 'end' : undefined}
          >
            <strong>{formatWatch(tip.seconds)}</strong>
            <span>{barName(tip, week)}</span>
          </div>
        ) : null}
      </div>
      <div className="viz-axis" aria-hidden="true">
        {bars.map((b, i) => <span key={b.day}>{axisLabel(b, i, n, range)}</span>)}
      </div>
    </div>
  );
}

/** The same numbers as the chart, as a table (every value without hovering). */
function WatchTable({ bars, week }) {
  return (
    <div className="scroll-y max-h-80">
      <table className="viz-table">
        <thead><tr><th scope="col">{week ? 'Week' : 'Day'}</th><th scope="col">Watch time</th></tr></thead>
        <tbody>
          {[...bars].reverse().map((b) => (
            <tr key={b.day}><td>{barName(b, week)}</td><td>{formatWatch(b.seconds)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Ranked horizontal bars, one hue, the value at each bar's tip. */
function ChannelBars({ channels }) {
  const max = channels[0]?.seconds || 1;
  return (
    <ol className="m-0 flex list-none flex-col gap-3 p-0" aria-label="Top channels">
      {channels.map((c) => (
        <li key={c.channelId || 'unknown'} className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] items-center gap-3 @3xl/stage:grid-cols-[minmax(0,8rem)_minmax(0,1fr)]">
          <span className="truncate text-[13px] font-semibold text-ink" title={c.name}>{c.name}</span>
          <span className="flex min-w-0 items-center gap-2">
            <span className="viz-hbar" style={{ width: `calc((100% - 4.75rem) * ${c.seconds / max})` }} />
            <span className="shrink-0 text-xs font-semibold tabular-nums text-ink-2">{formatWatch(c.seconds)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function TopVideos({ videos, onPlay }) {
  return (
    <ol className="m-0 flex list-none flex-col gap-2.5 p-0" aria-label="Most played videos">
      {videos.map((v, i) => {
        const video = v.video ?? { id: v.videoId, title: 'YouTube video', thumbnailUrl: thumbnailUrl(v.videoId), channelId: v.channelId };
        const channel = video.channelTitle || v.channelName;
        return (
          <li key={v.videoId} className="flex items-center gap-3">
            <span className="w-4 shrink-0 text-right text-xs font-bold tabular-nums text-ink-muted">{i + 1}</span>
            <Thumbnail video={video} onPlay={() => onPlay(video)} width={88} />
            <div className="min-w-0 flex-1">
              <div className="line-clamp-2 text-[13px] font-semibold leading-snug text-ink" title={video.title}>{video.title}</div>
              <div className="mt-0.5 truncate text-xs text-ink-muted">
                {[channel, `${v.plays} play${v.plays === 1 ? '' : 's'}`, formatWatch(v.seconds)].filter(Boolean).join(' · ')}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
