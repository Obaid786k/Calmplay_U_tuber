import { MAX_LINKS_PER_PASTE } from '@/config/app';

// Accepts: watch?v=, youtu.be/, /shorts/, /embed/, /live/, /v/, m. and music. hosts,
// youtube-nocookie.com/embed/, or a bare 11-character id on its own.
const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const HOSTS = new Set([
  'youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com',
  'youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com',
]);

/** @returns {{ videoId: string, startSeconds: number } | null} */
export function parseYouTubeInput(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  if (ID_RE.test(text)) return { videoId: text, startSeconds: 0 };
  const url = toUrl(text);
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  if (!HOSTS.has(host)) return null;

  let id = null;
  if (host === 'youtu.be') id = url.pathname.split('/')[1];
  else if (url.pathname === '/watch') id = url.searchParams.get('v');
  else id = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/)?.[1] ?? null;

  if (!id || !ID_RE.test(id)) return null;
  return { videoId: id, startSeconds: parseTime(url.searchParams.get('t') ?? url.searchParams.get('start')) };
}

const LIST_RE = /^[A-Za-z0-9_-]{2,64}$/;

/**
 * A playlist link (youtube.com/playlist?list=…) → its id. A watch link that also carries
 * &list= is a VIDEO link (that video plays), not a playlist.
 * @returns {string | null}
 */
export function parsePlaylistId(raw) {
  const url = toUrl(String(raw ?? '').trim());
  if (!url || !HOSTS.has(url.hostname.toLowerCase()) || url.pathname !== '/playlist') return null;
  const list = url.searchParams.get('list');
  return list && LIST_RE.test(list) ? list : null;
}

export function isPlaylistOnly(raw) {
  return parsePlaylistId(raw) != null;
}

/** Does this text look like it contains at least one link? (used to redirect the search box) */
export function looksLikeLink(text) {
  const r = extractVideos(text);
  return r.items.length > 0 || r.playlistIds.length > 0;
}

function toUrl(text) {
  try {
    return new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
}

/** "90" | "1h2m3s" | "2m" | "45s" → seconds */
export function parseTime(v) {
  if (!v) return 0;
  if (/^\d+$/.test(v)) return Number(v);
  const m = v.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
}

/**
 * Splits pasted text on whitespace / commas, de-duplicates, and caps the number of links.
 * Playlist links are collected separately (their videos are looked up later).
 * @returns {{ items: {videoId:string,startSeconds:number}[], invalid: number, playlists: number, playlistIds: string[], truncated: boolean }}
 */
export function extractVideos(text) {
  const tokens = String(text ?? '').split(/[\s,]+/).filter(Boolean);
  const seen = new Set();
  const items = [];
  const playlistIds = [];
  let invalid = 0;
  for (const token of tokens) {
    const parsed = parseYouTubeInput(token);
    const listId = parsed ? null : parsePlaylistId(token);
    if (parsed) {
      if (!seen.has(parsed.videoId)) {
        seen.add(parsed.videoId);
        items.push(parsed);
      }
    } else if (listId) {
      if (!playlistIds.includes(listId)) playlistIds.push(listId);
    } else {
      invalid += 1;
    }
  }
  const truncated = items.length > MAX_LINKS_PER_PASTE;
  return { items: items.slice(0, MAX_LINKS_PER_PASTE), invalid, playlists: playlistIds.length, playlistIds, truncated };
}

export function watchUrl(videoId, startSeconds = 0) {
  const t = startSeconds > 0 ? `&t=${Math.floor(startSeconds)}s` : '';
  return `https://www.youtube.com/watch?v=${videoId}${t}`;
}

export function thumbnailUrl(videoId) {
  return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
}
