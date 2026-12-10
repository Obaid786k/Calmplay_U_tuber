import { dayKey } from '@/features/stats/watchLog';

/*
  Turns the watch log (one row per day and video) into what the Stats page shows. Pure: the
  page reads the rows and your history / playlists / notes (for titles and channel names) and
  hands them in.
*/

/** Ranges the page offers. 90 days are shown per week so the bars stay readable. */
export const RANGES = [
  { id: '7d', label: '7 days', days: 7, bucket: 'day' },
  { id: '30d', label: '30 days', days: 30, bucket: 'day' },
  { id: '90d', label: '90 days', days: 91, bucket: 'week' },
];

/** Midnight (local) of the day `t` falls in. */
function startOfDay(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
/** `n` calendar days after `t` (DST-safe: steps by date, not by 24h). */
function addDays(t, n) {
  const d = new Date(t);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

/** Every day key of the range, oldest first. */
export function rangeDays(days, now = Date.now()) {
  const today = startOfDay(now);
  return Array.from({ length: days }, (_, i) => dayKey(addDays(today, i - days + 1)));
}

/** "1h 05m" style for the chart / tiles: under an hour "42 min", under a minute "< 1 min". */
export function formatWatch(sec) {
  const s = Math.round(sec || 0);
  if (s <= 0) return '0 min';
  if (s < 60) return '< 1 min';
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (!h) return `${m} min`;
  return m === 60 ? `${h + 1}h` : m ? `${h}h ${String(m).padStart(2, '0')}m` : `${h}h`;
}

/**
 * @param {{ rows: object[], range: typeof RANGES[number], now?: number,
 *   lookup?: { video: (id:string) => object|undefined, channel: (id:string) => string|undefined } }} input
 *   `rows`: the whole watch log (the streak and "counting since" look past the range).
 */
export function buildStats({ rows, range, now = Date.now(), lookup = { video: () => undefined, channel: () => undefined } }) {
  const days = rangeDays(range.days, now);
  const prevDays = rangeDays(range.days, addDays(startOfDay(now), -range.days));
  const inRange = new Set(days);
  const inPrev = new Set(prevDays);

  const perDay = new Map(days.map((d) => [d, 0]));
  const videos = new Map();
  const channels = new Map();
  let total = 0;
  let prevTotal = 0;
  let plays = 0;

  for (const r of rows) {
    if (inPrev.has(r.day)) { prevTotal += r.seconds || 0; continue; }
    if (!inRange.has(r.day)) continue;
    const secs = r.seconds || 0;
    total += secs;
    plays += r.plays || 0;
    perDay.set(r.day, perDay.get(r.day) + secs);
    const v = videos.get(r.videoId) ?? { videoId: r.videoId, channelId: r.channelId || '', seconds: 0, plays: 0 };
    v.seconds += secs;
    v.plays += r.plays || 0;
    if (!v.channelId && r.channelId) v.channelId = r.channelId;
    videos.set(r.videoId, v);
    const ck = r.channelId || '';
    channels.set(ck, (channels.get(ck) ?? 0) + secs);
  }

  // The chart: one bar per day, or per week (7 days, the last one ends today) for 90 days.
  const daily = days.map((d) => ({ day: d, seconds: perDay.get(d) }));
  const bars = range.bucket === 'week'
    ? Array.from({ length: Math.ceil(daily.length / 7) }, (_, i) => {
      const part = daily.slice(i * 7, i * 7 + 7);
      return { day: part[0].day, to: part[part.length - 1].day, seconds: part.reduce((a, b) => a + b.seconds, 0) };
    })
    : daily;

  const activeDays = daily.filter((d) => d.seconds >= 60).length;

  // Streak: days in a row with at least a minute watched, up to today (today may still be empty).
  // Over the whole log, not just this range.
  const allDays = new Map();
  let since = null;
  for (const r of rows) {
    allDays.set(r.day, (allDays.get(r.day) ?? 0) + (r.seconds || 0));
    if ((r.seconds || 0) > 0 && (!since || r.day < since)) since = r.day;
  }
  let streak = 0;
  for (let i = 0; ; i += 1) {
    const d = dayKey(addDays(startOfDay(now), -i));
    if ((allDays.get(d) ?? 0) >= 60) streak += 1;
    else if (i > 0) break;
    if (i > 3660) break;
  }

  const topChannels = [...channels.entries()]
    .filter(([, s]) => s >= 1)
    .map(([channelId, seconds]) => ({ channelId, seconds, name: (channelId && lookup.channel(channelId)) || (channelId ? 'A YouTube channel' : 'Unknown channel') }))
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 6);

  const topVideos = [...videos.values()]
    .filter((v) => v.plays > 0 || v.seconds >= 60)
    .sort((a, b) => b.plays - a.plays || b.seconds - a.seconds)
    .slice(0, 8)
    .map((v) => ({ ...v, video: lookup.video(v.videoId) ?? null, channelName: v.channelId ? lookup.channel(v.channelId) : undefined }));

  return {
    total,
    prevTotal,
    change: prevTotal > 0 ? (total - prevTotal) / prevTotal : null,
    videos: videos.size,
    plays,
    average: total / range.days,
    activeDays,
    streak,
    since,
    bars,
    peak: bars.reduce((m, b) => Math.max(m, b.seconds), 0),
    topChannels,
    topVideos,
  };
}

/** Clean y-axis ticks in minutes for a peak in seconds: 0 / 15 / 30 / 45 min, or 0 / 1h / 2h… */
export function minuteTicks(peakSec) {
  const peakMin = Math.max(1, peakSec / 60);
  const steps = [1, 2, 5, 10, 15, 20, 30, 60, 120, 180, 240, 360, 480, 720];
  const step = steps.find((s) => peakMin / s <= 4) ?? 720;
  const top = Math.max(step, Math.ceil(peakMin / step) * step);
  const ticks = [];
  for (let m = 0; m <= top; m += step) ticks.push(m);
  return { ticks, top: top * 60 };
}

export const tickLabel = (min) => (min === 0 ? '0' : min % 60 === 0 ? `${min / 60}h` : min > 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min}m`);

