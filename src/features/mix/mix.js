/*
  "Mix for you" — suggestions made on this device from what you already have: your history and
  your playlists. No API call, nothing leaves the device. Each video gets a score from simple,
  explainable signals, and the card says why it's there:

    · more from the channel you're watching now
    · a favourite (played 3+ times)
    · one you haven't played in a while (2+ weeks)
    · in one of your playlists
    · just played (last 6 hours) counts against it — no repeats of what you just heard

  A little seeded randomness keeps the mix fresh without reshuffling on every render: the same
  video + day + "New mix" press always gives the same mix. At most 3 videos per channel.
*/

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PER_CHANNEL = 3;

/** Small fast seeded random numbers (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const usable = (v) => v.embeddable !== false && v.liveStatus !== 'upcoming' && v.liveStatus !== 'live'
  && !v.removedFromYouTube && !v.unresolved && v.title && v.title !== 'YouTube video';

/**
 * @param {{
 *   history: object[],            // history rows
 *   playlistItems?: object[],     // playlist item rows
 *   playlistNames?: Map<string,string>,
 *   excludeIds?: Iterable<string>, // the playing video, the queue…
 *   current?: { id: string, channelTitle?: string } | null,
 *   now?: number, seed?: number, size?: number,
 *   fillUp?: boolean,             // more pages: once every channel has its 3, the rest follow
 * }} input
 * @returns {{ video: object, reason: string, score: number }[]}
 */
export function buildMix({ history, playlistItems = [], playlistNames = new Map(), excludeIds = [], current = null, now = Date.now(), seed = 1, size = 12, fillUp = false }) {
  const skip = new Set(excludeIds);
  if (current?.id) skip.add(current.id);
  const random = rng(seed);

  // One candidate per video: history first (it has play counts), playlists add to it.
  const byId = new Map();
  for (const r of history) {
    if (skip.has(r.videoId) || !usable(r)) continue;
    byId.set(r.videoId, { row: r, plays: r.playCount ?? 1, playedAt: r.playedAt ?? 0, playlist: null });
  }
  for (const it of playlistItems) {
    if (skip.has(it.videoId) || !usable(it)) continue;
    const c = byId.get(it.videoId);
    if (c) { c.playlist ??= playlistNames.get(it.playlistId) ?? null; continue; }
    byId.set(it.videoId, { row: it, plays: 0, playedAt: 0, playlist: playlistNames.get(it.playlistId) ?? null });
  }

  const channel = current?.channelTitle?.trim();
  const scored = [...byId.values()].map((c) => {
    const reasons = [];
    let score = random();
    if (channel && c.row.channelTitle === channel) { score += 4; reasons.push([4, `More from ${channel}`]); }
    if (c.plays >= 3) { const s = Math.min(3, 1 + Math.log2(c.plays)); score += s; reasons.push([s, `You've played it ${c.plays}×`]); }
    if (c.playedAt && now - c.playedAt > 14 * DAY) { score += 1.5; reasons.push([1.5, "Haven't played in a while"]); }
    if (c.playlist) { score += c.plays ? 1 : 1.5; reasons.push([1, c.plays ? `In ${c.playlist}` : `In ${c.playlist} · not played yet`]); }
    if (c.playedAt && now - c.playedAt < 6 * HOUR) score -= 3;
    reasons.sort((a, b) => b[0] - a[0]);
    return {
      video: {
        id: c.row.videoId, title: c.row.title, channelId: c.row.channelId, channelTitle: c.row.channelTitle,
        thumbnailUrl: c.row.thumbnailUrl, durationSec: c.row.durationSec, liveStatus: c.row.liveStatus, embeddable: c.row.embeddable,
      },
      reason: reasons[0]?.[1] ?? 'From your history',
      score,
    };
  }).sort((a, b) => b.score - a.score);

  // Keep it varied: a few per channel. Loading more (fillUp): when that runs out, the rest follow in
  // score order — after the varied ones, so what's already on screen never changes or moves.
  const perChannel = new Map();
  const out = [];
  const later = [];
  for (const s of scored) {
    const ch = s.video.channelTitle || s.video.id;
    const n = perChannel.get(ch) ?? 0;
    if (n >= PER_CHANNEL) { later.push(s); continue; }
    perChannel.set(ch, n + 1);
    out.push(s);
    if (out.length >= size) return out;
  }
  if (fillUp) for (const s of later) { if (out.length >= size) break; out.push(s); }
  return out;
}
