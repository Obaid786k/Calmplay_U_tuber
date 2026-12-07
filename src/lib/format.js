export function formatDuration(sec) {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return '';
  const s = Math.floor(sec % 60);
  const m = Math.floor((sec / 60) % 60);
  const h = Math.floor(sec / 3600);
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function formatTotal(sec) {
  if (!sec) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}

export function formatCount(n) {
  if (n == null || !Number.isFinite(n)) return '';
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${trim(n / 1000)}K`;
  if (n < 1_000_000_000) return `${trim(n / 1_000_000)}M`;
  return `${trim(n / 1_000_000_000)}B`;
}

function trim(x) {
  return x >= 100 ? String(Math.round(x)) : x.toFixed(1).replace(/\.0$/, '');
}

const rtf = typeof Intl !== 'undefined' ? new Intl.RelativeTimeFormat('en', { numeric: 'auto' }) : null;

export function formatAgo(dateish, now = Date.now()) {
  if (!dateish) return '';
  const t = typeof dateish === 'number' ? dateish : Date.parse(dateish);
  if (!Number.isFinite(t)) return '';
  const diff = Math.round((t - now) / 1000);
  const abs = Math.abs(diff);
  const units = [
    ['year', 31_536_000], ['month', 2_592_000], ['week', 604_800],
    ['day', 86_400], ['hour', 3600], ['minute', 60],
  ];
  if (abs < 60) return 'just now';
  for (const [unit, size] of units) {
    if (abs >= size) return rtf ? rtf.format(Math.round(diff / size), unit) : `${Math.round(abs / size)} ${unit}s ago`;
  }
  return 'just now';
}

export function formatClock(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** The time label for a history row, matched to its day group (older rows include the day). */
export function formatWhen(ts, group, now = Date.now()) {
  if (group === 'Today') return formatAgo(ts, now);
  if (group === 'Yesterday') return formatClock(ts);
  const d = new Date(ts);
  if (group === 'This week') return `${d.toLocaleDateString([], { weekday: 'short' })} ${formatClock(ts)}`;
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/** Today / Yesterday / This week / Earlier — recalculated at render so timezone changes are fine. */
export function dayGroup(ts, now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= start) return 'Today';
  if (ts >= start - 86_400_000) return 'Yesterday';
  if (ts >= start - 6 * 86_400_000) return 'This week';
  return 'Earlier';
}

export function greeting(date = new Date()) {
  const h = date.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}
