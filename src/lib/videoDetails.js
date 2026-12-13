import { api } from '@/lib/apiClient';
import { thumbnailUrl } from '@/lib/youtubeUrl';

const OEMBED_URL = 'https://www.youtube.com/oembed';
const OEMBED_AT_ONCE = 4;        // requests in flight together (a playlist can bring 200 videos)
const OEMBED_TIMEOUT_MS = 8000;

/**
 * Details of videos for the rows that show "being looked up" (queue, history, playlists, notes).
 * Our API when there is one. Without it (no backend yet → NOT_AVAILABLE), YouTube's public oEmbed
 * answers instead — one small request per video, no key: the title and the channel name (no
 * duration). Same shape as api.videos: { items, notFound }.
 *
 * A video oEmbed refuses (private, removed, not embeddable…) comes back as a plain "YouTube video",
 * so its row stops waiting; one it can't reach (offline) is left out and tried again later.
 *
 * @param {string[]} ids
 * @param {{ onItems?: (items: object[]) => void }} [opts] onItems: oEmbed answers as they come in,
 *   so a long list fills in row by row instead of all at the end
 * @returns {Promise<{ items: object[], notFound: string[] }>}
 */
export async function fetchVideoDetails(ids, { onItems } = {}) {
  try {
    return await api.videos(ids);
  } catch (err) {
    if (err?.code !== 'NOT_AVAILABLE') throw err;
    return oembedDetails(ids, onItems);
  }
}

async function oembedDetails(ids, onItems) {
  const items = [];
  const queue = [...ids];
  const worker = async () => {
    while (queue.length) {
      const item = await oembedOne(queue.shift());
      if (item) { items.push(item); onItems?.([item]); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(OEMBED_AT_ONCE, ids.length) }, worker));
  return { items, notFound: [] };
}

async function oembedOne(id) {
  const base = { id, channelId: '', channelTitle: '', thumbnailUrl: thumbnailUrl(id), durationSec: 0, liveStatus: 'none' };
  const url = `${OEMBED_URL}?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout?.(OEMBED_TIMEOUT_MS) });
    if (res.ok) {
      const d = await res.json();
      return { ...base, title: d.title || 'YouTube video', channelTitle: d.author_name || '' };
    }
    return res.status >= 400 && res.status < 500 ? { ...base, title: 'YouTube video' } : null;
  } catch {
    return null; // offline / timed out: try again later
  }
}
