import { loadYouTubeIframeApi } from '@/lib/youtubeIframeApi';
import { PLAYER_HOST } from '@/config/app';

const TIMEOUT_MS = 15_000;

/**
 * The video ids of a public YouTube playlist, in order — without our backend and without an API
 * key. A small, invisible, muted YouTube player (separate from the real one, which is never
 * touched) cues the playlist, we read its list, and remove it again. Nothing plays.
 *
 * YouTube hands an embedded player at most about 200 ids. Private playlists, "Watch later" and
 * "Liked videos" can't be read this way → rejects.
 *
 * @param {string} listId
 * @returns {Promise<string[]>}
 */
export async function fetchPlaylistVideoIds(listId, { timeoutMs = TIMEOUT_MS } = {}) {
  const YT = await loadYouTubeIframeApi();
  return new Promise((resolve, reject) => {
    // Invisible and inert, but INSIDE the screen, behind the page: phone browsers slow down (or
    // hold back) a cross-origin frame that is off screen, and the list then took many seconds.
    // Laid out, not display:none (a display:none iframe may never load).
    const holder = document.createElement('div');
    holder.setAttribute('aria-hidden', 'true');
    holder.setAttribute('inert', '');
    holder.dataset.playlistReader = '';
    holder.style.cssText = 'position:fixed;left:0;top:0;z-index:-1;width:320px;height:180px;opacity:0;pointer-events:none;overflow:hidden;';
    const mount = document.createElement('div');
    holder.appendChild(mount);
    document.body.appendChild(holder);

    let player = null;
    let done = false;
    const finish = (ids, err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { player?.destroy?.(); } catch { /* already gone */ }
      holder.remove();
      if (err) reject(err); else resolve(ids);
    };
    const timer = setTimeout(() => finish(null, new Error('PLAYLIST_TIMEOUT')), timeoutMs);
    const read = () => {
      let ids = null;
      try { ids = player?.getPlaylist?.(); } catch { /* not ready yet */ }
      if (Array.isArray(ids) && ids.length) finish(ids.filter((id) => /^[A-Za-z0-9_-]{11}$/.test(id)));
    };

    try {
      player = new YT.Player(mount, {
        host: PLAYER_HOST,
        width: 320,
        height: 180,
        playerVars: { listType: 'playlist', list: listId, autoplay: 0, controls: 0, mute: 1, playsinline: 1, origin: window.location.origin },
        events: {
          onReady: () => {
            read();
            if (!done) { try { player.cuePlaylist({ listType: 'playlist', list: listId }); } catch { /* keep waiting */ } }
          },
          onStateChange: read,
          onError: (e) => finish(null, new Error(`PLAYLIST_ERROR_${e?.data ?? ''}`)),
        },
      });
    } catch (err) {
      finish(null, err);
    }
  });
}
