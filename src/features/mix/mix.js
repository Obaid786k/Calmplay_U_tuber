import { markSimilar } from '@/features/mix/similar';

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

  Under the player (`similar`) the videos most like the one playing come first, the most similar on
  top (similar.js); this mix follows them, and takes over when nothing is like it.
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
 * Everything that could be suggested, best first. Cheap to page through: a card is only made for
 * what's shown (`cardOf`).
 * @param {{
 *   history: object[],            // history rows
 *   playlistItems?: object[],     // playlist item rows
 *   playlistNames?: Map<string,string>,
 *   excludeIds?: Iterable<string>, // the playing video, the queue…
 *   current?: { id: string, title?: string, channelTitle?: string } | null,
 *   similar?: boolean,            // the ones most like `current` first
 *   together?: Map<string, number>, // similar: videoId → days it was watched on as well
 *   shuffled?: boolean,           // similar: "New mix" was pressed — the similar ones change places a little
 *   now?: number, seed?: number,
 * }} input
 * @returns {{ list: object[], varied: number, alike: number }} varied: how many before every channel
 *   has had its 3 · alike: how many are similar to `current`
 */
export function rankMix({ history, playlistItems = [], playlistNames = new Map(), excludeIds = [], current = null, similar = false, together, shuffled = false, now = Date.now(), seed = 1 }) {
  const skip = new Set(excludeIds);
  if (current?.id) skip.add(current.id);
  const random = rng(seed);

  // One candidate per video: history first (it has play counts), playlists add to it.
  const byId = new Map();
  for (const r of history) {
    if (skip.has(r.videoId) || !usable(r)) continue;
    byId.set(r.videoId, { row: r, plays: r.playCount ?? 1, playedAt: r.playedAt ?? 0, playlist: null, lists: null, like: 0, why: null, score: 0 });
  }
  const currentLists = new Set();
  for (const it of playlistItems) {
    if (it.videoId === current?.id) currentLists.add(it.playlistId);
    if (skip.has(it.videoId) || !usable(it)) continue;
    let c = byId.get(it.videoId);
    if (!c) { c = { row: it, plays: 0, playedAt: 0, playlist: null, lists: null, like: 0, why: null, score: 0 }; byId.set(it.videoId, c); }
    c.playlist ??= playlistNames.get(it.playlistId) ?? null;
    (c.lists ??= new Set()).add(it.playlistId);
  }

  const candidates = [...byId.values()];
  const justPlayed = (c) => c.playedAt && now - c.playedAt < 6 * HOUR;
  if (similar && current) markSimilar(current, candidates, { lists: currentLists, listNames: playlistNames, together });

  const channel = current?.channelTitle?.trim();
  const alike = [];
  const rest = [];
  for (const c of candidates) {
    const luck = random();
    if (c.like > 0) {
      // Similar: likeness decides; plays and luck only settle ties. What you just heard steps back.
      c.score = c.like * (justPlayed(c) ? 0.6 : 1) * (shuffled ? 0.7 + 0.6 * luck : 1) + 0.03 * Math.log2(1 + c.plays) + 0.01 * luck;
      alike.push(c);
    } else {
      const points = reasonsFor(c, channel, now).reduce((n, [p]) => n + p, 0);
      // (a playlist it's in counts a little more when it hasn't been played yet)
      c.score = luck + points + (c.playlist && !c.plays ? 0.5 : 0) - (justPlayed(c) ? 3 : 0);
      rest.push(c);
    }
  }
  const best = (a, b) => b.score - a.score;
  alike.sort(best);
  rest.sort(best);

  // Keep the mix varied: a few per channel. When that runs out, the others follow in score order —
  // after the varied ones, so what's already on screen never changes or moves.
  const perChannel = new Map();
  const varied = [];
  const later = [];
  for (const c of rest) {
    const ch = c.row.channelTitle || c.row.videoId;
    const n = perChannel.get(ch) ?? 0;
    if (n >= PER_CHANNEL) { later.push(c); continue; }
    perChannel.set(ch, n + 1);
    varied.push(c);
  }
  return { list: alike.concat(varied, later), varied: alike.length + varied.length, alike: alike.length };
}

/** Why a video is in the mix: [points, the line on its card]. */
function reasonsFor(c, channel, now) {
  const reasons = [];
  if (channel && c.row.channelTitle === channel) reasons.push([4, `More from ${channel}`]);
  if (c.plays >= 3) reasons.push([Math.min(3, 1 + Math.log2(c.plays)), `You've played it ${c.plays}×`]);
  if (c.playedAt && now - c.playedAt > 14 * DAY) reasons.push([1.5, "Haven't played in a while"]);
  if (c.playlist) reasons.push([1, c.plays ? `In ${c.playlist}` : `In ${c.playlist} · not played yet`]);
  return reasons;
}

/** What a card shows for one of rankMix's candidates. */
export function cardOf(c, current = null, now = Date.now()) {
  const { row } = c;
  return {
    video: {
      id: row.videoId, title: row.title, channelId: row.channelId, channelTitle: row.channelTitle,
      thumbnailUrl: row.thumbnailUrl, durationSec: row.durationSec, liveStatus: row.liveStatus, embeddable: row.embeddable,
    },
    reason: c.why?.() ?? reasonsFor(c, current?.channelTitle?.trim(), now).sort((a, b) => b[0] - a[0])[0]?.[1] ?? 'From your history',
    score: c.score,
  };
}

/**
 * The first `size` cards. `fillUp`: once every channel has had its 3, the rest follow.
 * @returns {{ video: object, reason: string, score: number }[]}
 */
export function buildMix({ size = 12, fillUp = false, ...input }) {
  const { list, varied } = rankMix(input);
  return list.slice(0, fillUp ? size : Math.min(size, varied)).map((c) => cardOf(c, input.current, input.now));
}
