import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { loadYouTubeIframeApi } from '@/lib/youtubeIframeApi';
import { PLAYER_HOST, PREVIOUS_RESTART_SECONDS, RESUME_MIN_SECONDS, RESUME_SAVE_EVERY_MS } from '@/config/app';
import { queueRepo, rowToVideo } from '@/features/queue/queueRepo';
import { historyRepo, historyRowToVideo } from '@/features/history/historyRepo';
import { settingsRepo, useSettings } from '@/features/settings/settingsRepo';
import { describePlayerError } from '@/features/player/playerErrors';
import { resumeStore } from '@/features/player/resumeStore';
import { useStreamQuality } from '@/features/player/streamQuality';
import { reportVideoClick } from '@/features/player/videoClicks';
import { usePlayerControls, showCaptions, hideCaptions } from '@/features/player/usePlayerControls';
import { useMediaSession } from '@/features/player/useMediaSession';
import { primeKeepAlive, keepAwake } from '@/features/player/audioKeepAlive';
import { makeSleep, sleepDue, sleepSetText } from '@/features/player/sleepTimer';
import { notify } from '@/lib/notify';
import { flashOsd } from '@/features/player/osd';
import { looksLikeLink, watchUrl } from '@/lib/youtubeUrl';
import { SHARED_TEXT } from '@/features/ui/shareTarget';
import { useUiMaybe } from '@/features/ui/UiProvider';

const PlayerContext = createContext(null);

const YT_STATE = { '-1': 'unstarted', 0: 'ended', 1: 'playing', 2: 'paused', 3: 'buffering', 5: 'cued' };
const BACK_STACK_MAX = 50;
// A video we asked to play that still hasn't started after this long is treated like a hiccup
// (one retry, then move on). Only checked while the tab is visible — see armStallCheck.
const STALL_MS = 12_000;
// YouTube's frame itself (not a video) never got ready: say so after this long, with "Try again" —
// it may still come on a very slow connection, and then it just plays. Offline: almost at once.
const FRAME_READY_MS = 20_000;
const FRAME_READY_OFFLINE_MS = 2500;
// A playback hiccup this close to the end counts as the end (see handleError).
const END_GRACE_S = 5;
// Captions: the setting is applied again this long after a video starts / the setting changes,
// in case YouTube switched them by itself meanwhile (see applyCaptions).
const CAPTIONS_AGAIN_MS = [1500, 4000];

/**
 * Statuses in which the video is on its way or playing: the Play button shows "Pause" and
 * Space / K pause it. (Pausing while it's still loading must work too.)
 */
export const isPlayingStatus = (status) => status === 'playing' || status === 'buffering' || status === 'loading';

/** Queue rows the embedded player can never play. */
const isBlocked = (row) => row.embeddable === false || row.liveStatus === 'upcoming';

/**
 * Owns the one YouTube player for the whole app and everything about playback:
 * what is current, auto-advance, loop / repeat, history logging, resume and the sleep timer.
 * The small remote-control actions (volume, seek, speed…) live in usePlayerControls.
 */
export function PlayerProvider({ children }) {
  const { settings, loaded } = useSettings();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [current, setCurrent] = useState(null);       // VideoSummary + startSeconds
  const [status, setStatusState] = useState('idle');  // idle | loading | playing | paused | buffering | ended | cued | error
  const [error, setError] = useState(null);           // { code, ...describePlayerError }
  const [note, setNote] = useState(null);             // calm inline note under the player
  const [pendingAdvance, setPendingAdvance] = useState(false);

  // The player view opens when YOU play something (a card, the queue, search, a link) — not for
  // the next video in the queue, an earbud press, or continuing on reload (those stay where you are:
  // Home / a page, with the mini player).
  const ui = useUiMaybe();
  const uiRef = useRef(ui);
  uiRef.current = ui;
  const openPlayer = () => { uiRef.current?.reportVideo(true); uiRef.current?.openPlayer(); };
  useEffect(() => { uiRef.current?.reportVideo(!!current); }, [current]);

  const hostRef = useRef(null);        // DOM node the iframe replaces
  const stageRef = useRef(null);       // wrapper we watch for visibility
  const ytRef = useRef(null);          // YT.Player instance
  const readyRef = useRef(false);
  const requestRef = useRef(null);     // { video, mode: 'play'|'cue', auto, token }
  const loggedTokenRef = useRef(null);
  const tokenRef = useRef(0);
  const inViewRef = useRef(true);
  const currentRef = useRef(null);
  currentRef.current = current;
  // Status is mirrored into a ref right away, so Space / media keys read the real state even
  // before React re-renders.
  const statusRef = useRef('idle');
  const setStatus = useCallback((next) => {
    const value = typeof next === 'function' ? next(statusRef.current) : next;
    statusRef.current = value;
    setStatusState(value);
  }, []);
  const errorRef = useRef(null);
  errorRef.current = error;
  // Errors are mirrored into errorRef immediately (not only on the next render): the advance
  // path runs straight from player events, often in a hidden tab, before React re-renders.
  const setErr = useCallback((err) => { errorRef.current = err; setError(err); }, []);

  // Background safety net: do we expect the loaded video to be playing?
  const wantPlayingRef = useRef(false);  // true after loadVideoById (play); false on cue, ended, pause, error
  const startedRef = useRef(false);      // the wanted video reached "playing" at least once
  const nudgedTokenRef = useRef(null);   // the request we already nudged with playVideo() (once each)
  const pausedEarlyRef = useRef(false);  // paused by the user while it was still loading
  // Player hiccups (e.g. error 5): one quiet retry per video before giving up / moving on.
  const retryRef = useRef({ videoId: null, count: 0, played: false }); // played: it has been on screen, playing
  const lastLoggedIdRef = useRef(null);  // a retry of the same video must not count as a new play
  const speedRef = useRef(1);            // chosen playback speed, kept for the next videos too
  const mutedForAutoplayRef = useRef(false);

  // The queue row the current video came from, and its place in the queue. "Next" carries on
  // from that place (the row after it), wrapping to the top. With Loop on the row stays in the
  // queue (marked "Playing"); without it the row has left the queue but its place is kept.
  // Null when the video didn't come from the queue (search, history, a pasted link).
  const queueRowRef = useRef(null);      // { id, position }
  const [queueRow, setQueueRowState] = useState(null);
  const queueRowId = queueRow?.id ?? null;

  const backRef = useRef([]);            // videos played earlier this session, newest last (for "Previous")
  const historyCursorRef = useRef(null); // playedAt of the history row "Previous" last went to
  const visitedBackRef = useRef(new Set()); // videos this run of "Previous" presses already passed

  // Sleep timer: { endsAt, minutes } | { atEnd: true } | null
  const [sleep, setSleepState] = useState(null);
  const sleepRef = useRef(null);
  const setSleep = useCallback((s) => { sleepRef.current = s; setSleepState(s); }, []);

  const controls = usePlayerControls({ ytRef, readyRef, currentRef, stageRef, speedRef, mutedForAutoplayRef });

  // The quality YouTube really streams in (it can only be chosen in the video's own ⚙ menu), and a
  // heads-up when a video starts far above the low quality you were watching in (streamQuality.js).
  const quality = useStreamQuality({
    ytRef,
    onWentUp: (last, now) => {
      const detail = `You were watching in ${last}p. To save data, set it again in the video: ⚙ → Quality.`;
      setNote((n) => n ?? { kind: 'quality', text: `YouTube is back to ${now}p. ${detail}` });
      const view = uiRef.current; // the note sits under the player: elsewhere (Home, cinema mode) say it here
      if (view && (view.mainView !== 'player' || view.focusMode)) notify.warning(`YouTube is back to ${now}p`, { detail, id: 'quality' });
    },
    onLowered: () => setNote((n) => (n?.kind === 'quality' ? null : n)), // set low again: said and done
  });
  const { reset: resetQuality, started: qualityStarted, changed: qualityChanged } = quality;

  // ---------- low-level: talk to the iframe ----------
  const applyRequest = useCallback(() => {
    const req = requestRef.current;
    const yt = ytRef.current;
    if (!req || !yt || !readyRef.current) return;
    const args = { videoId: req.video.id, startSeconds: req.video.startSeconds || 0 };
    startedRef.current = false;
    pausedEarlyRef.current = false;
    if (req.mode === 'cue') {
      wantPlayingRef.current = false;
      yt.cueVideoById(args);
    } else {
      wantPlayingRef.current = true;
      yt.loadVideoById(args);
      armStallCheck(req.token);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Watchdog for a load that never starts (YouTube sometimes leaves it "unstarted" with nothing
   * loaded, and no error). In a hidden tab it only keeps waiting: the browser may be holding
   * playback back on purpose, and the visibilitychange safety net presses play on return —
   * we must never skip through the queue just because the tab is in the background.
   */
  const stallTimerRef = useRef(0);
  const armStallCheck = (token) => {
    clearTimeout(stallTimerRef.current);
    const check = () => {
      const req = requestRef.current;
      if (!req || req.token !== token || !wantPlayingRef.current || startedRef.current) return;
      if (document.visibilityState !== 'visible') { stallTimerRef.current = setTimeout(check, STALL_MS); return; }
      handleErrorRef.current('STALLED');
    };
    stallTimerRef.current = setTimeout(check, STALL_MS);
  };
  useEffect(() => () => clearTimeout(stallTimerRef.current), []);

  /** Once per request: the browser left a wanted video unstarted / cued (common in hidden tabs). */
  const nudgePlay = useCallback(() => {
    if (!wantPlayingRef.current) return;
    const token = requestRef.current?.token ?? null;
    if (nudgedTokenRef.current === token) return;
    nudgedTokenRef.current = token;
    try { ytRef.current?.playVideo?.(); } catch { /* not ready */ }
  }, []);

  const frameTimerRef = useRef(0);
  const frameLateRef = useRef(false); // built, but not ready in time: replace it rather than wait on
  const frameFailed = useCallback(() => {
    wantPlayingRef.current = false;
    setStatus('error');
    setErr({ code: 'YT_API_LOAD_FAILED', ...describePlayerError('YT_API_LOAD_FAILED') });
  }, [setErr, setStatus]);
  /** A frame that never got ready (made offline, or the connection dropped while it loaded) is dead
   *  for good: nothing can be sent to it, whatever is played next. Out with it. */
  const dropDeadFrame = useCallback(() => {
    clearTimeout(frameTimerRef.current);
    frameLateRef.current = false;
    const dead = ytRef.current;
    if (!dead || readyRef.current) return;
    ytRef.current = null;
    try { dead.destroy?.(); } catch { /* it never started */ }
    hostRef.current?.replaceChildren();
  }, []);

  const ensurePlayer = useCallback(async () => {
    if (frameLateRef.current) dropDeadFrame();
    if (ytRef.current || !hostRef.current) return;
    try {
      const YT = await loadYouTubeIframeApi();
      if (ytRef.current || !hostRef.current) return;
      // The API replaces the node it is given, so hand it a child React doesn't own.
      const mount = document.createElement('div');
      hostRef.current.replaceChildren(mount);
      clearTimeout(frameTimerRef.current);
      frameTimerRef.current = setTimeout(() => {
        if (readyRef.current || !ytRef.current) return;
        frameLateRef.current = true;
        if (requestRef.current) frameFailed();
      }, navigator.onLine === false ? FRAME_READY_OFFLINE_MS : FRAME_READY_MS);
      ytRef.current = new YT.Player(mount, {
        host: PLAYER_HOST,
        width: '100%',
        height: '100%',
        playerVars: {
          playsinline: 1,
          rel: 0,
          fs: 1,
          controls: 1,
          origin: window.location.origin,
          hl: (navigator.language || 'en').split('-')[0],
        },
        events: {
          onReady: () => {
            clearTimeout(frameTimerRef.current);
            frameLateRef.current = false;
            readyRef.current = true;
            if (errorRef.current?.code === 'YT_API_LOAD_FAILED') { // late, but here: carry on
              setErr(null);
              setStatus(requestRef.current?.mode === 'cue' ? 'cued' : 'loading');
            }
            applyRequest();
          },
          onStateChange: (e) => handleStateRef.current(e.data),
          onError: (e) => handleErrorRef.current(e.data),
          onAutoplayBlocked: () => handleAutoplayBlockedRef.current(),
          // Speed changed in YouTube's own ⚙ menu: remember it too, so Shift + arrows step on
          // from there and the next video keeps it.
          onPlaybackQualityChange: (e) => qualityChanged(e.data),
          onPlaybackRateChange: (e) => { if (typeof e.data === 'number' && e.data > 0) speedRef.current = e.data; },
        },
      });
    } catch {
      frameFailed();
    }
  }, [applyRequest, setErr, setStatus, qualityChanged, dropDeadFrame, frameFailed]);

  // Back online with a video waiting for a player that never loaded: build a new one and go on with
  // that video by itself. (A player that was ready before recovers on its own.)
  useEffect(() => {
    const onOnline = () => {
      const req = requestRef.current;
      if (!req || readyRef.current) return;
      dropDeadFrame();
      setErr(null);
      setStatus(req.mode === 'cue' ? 'cued' : 'loading');
      ensurePlayer();
    };
    window.addEventListener('online', onOnline);
    return () => { window.removeEventListener('online', onOnline); clearTimeout(frameTimerRef.current); };
  }, [dropDeadFrame, ensurePlayer, setErr, setStatus]);

  // Fetch YouTube's player script once the page is idle, not when the first video is asked for:
  // on a phone that load (two scripts, one after the other) was part of every "first video is slow".
  useEffect(() => {
    const preload = () => { loadYouTubeIframeApi().catch(() => { /* tried again when a video starts */ }); };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(preload, { timeout: 3000 });
      return () => window.cancelIdleCallback?.(id);
    }
    const id = setTimeout(preload, 1500);
    return () => clearTimeout(id);
  }, []);

  // ---------- start a video ----------
  const start = useCallback((video, { mode = 'play', auto = false, back = false, queueRow = null, retry = false, quiet = false, open = false } = {}) => {
    tokenRef.current += 1;
    const token = tokenRef.current;
    if (retryRef.current.videoId !== video.id) retryRef.current = { videoId: video.id, count: 0, played: false };
    queueRowRef.current = queueRow;
    setQueueRowState(queueRow);
    queueRepo.setPlaying(queueRow?.id);
    // Remember what was on screen so "Previous" can walk back through this session.
    const prev = currentRef.current;
    if (!back) {
      historyCursorRef.current = null;
      visitedBackRef.current = new Set();
      if (prev && prev.id !== video.id && mode !== 'cue') {
        backRef.current = [...backRef.current.filter((v) => v.id !== prev.id), prev].slice(-BACK_STACK_MAX);
      }
    }
    currentRef.current = video;
    setCurrent(video);
    if (open) openPlayer();
    setErr(null);
    setNote(null);
    setPendingAdvance(false);

    if (video.embeddable === false || video.liveStatus === 'upcoming') {
      const code = video.embeddable === false ? 'NOT_EMBEDDABLE' : 'UPCOMING';
      try { ytRef.current?.stopVideo?.(); } catch { /* player not ready */ }
      requestRef.current = null;
      wantPlayingRef.current = false;
      setStatus('error');
      setErr({ code, ...describePlayerError(code) });
      if (auto) skipAfterError(video);
      return;
    }

    // quiet: continuing on reload — not a new play for History.
    requestRef.current = { video, mode, auto, token, retry, quiet };
    resetQuality();
    setStatus(mode === 'cue' ? 'cued' : 'loading');
    if (ytRef.current && readyRef.current) applyRequest();
    else ensurePlayer();
  }, [applyRequest, ensurePlayer, setErr, setStatus, resetQuality]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Play a video directly (Recent, History, search, Popular, a pasted link). It goes on TOP of
   * the queue marked "Playing" — the queue always shows what's on and what follows it — and the
   * queue carries on from there when it ends. Already queued → it's moved to the top, not doubled.
   */
  const playNow = useCallback(async (video) => {
    if (currentRef.current?.id === video.id && statusRef.current !== 'error') {
      wantPlayingRef.current = true;
      try { ytRef.current?.playVideo?.(); } catch { /* not ready */ }
      openPlayer();
      return;
    }
    const cur = queueRowRef.current;
    // Loop off: the video it replaces has been played, so it leaves the queue.
    if (cur && !settingsRef.current.loopQueue) await queueRepo.remove(cur.id);
    const row = await queueRepo.putOnTop(video);
    start(video, { mode: 'play', queueRow: row, open: true });
  }, [start]);

  /** Take the next playable queue item. `auto` = scripted (end of video / skip). */
  const playNext = useCallback(async ({ auto = false } = {}) => {
    const s = settingsRef.current;
    const finished = currentRef.current;
    if (auto && s.repeatOne && finished && !errorRef.current) {
      wantPlayingRef.current = true;
      try { ytRef.current.seekTo(0, true); ytRef.current.playVideo(); } catch { /* not ready */ }
      return;
    }
    const notifySkipped = (row) => notify.warning(`Skipped ${row.title}`, {
      detail: "The owner doesn't allow it here",
      action: { label: 'Open', onClick: () => window.open(watchUrl(row.videoId), '_blank', 'noopener,noreferrer') },
      id: 'skipped',
    });
    const nothingLeft = (allBlocked) => {
      if (allBlocked) notify.warning('Nothing in your queue can play here', { detail: 'Open those videos on YouTube instead.', id: 'skipped' });
      else if (!auto) notify.info('Your queue is empty', { id: 'queue-empty', detail: 'Paste a link or add from History.' });
      setStatus((st) => (st === 'playing' ? st : 'ended'));
    };

    // Where the playing row is NOW. Read from the database, not from when it started: the
    // queue may have been shuffled or dragged since, and "Next" must follow the order on screen.
    const cur = queueRowRef.current;
    const curRow = cur ? await queueRepo.get(cur.id) : null;
    const from = curRow ? curRow.position : cur ? cur.position : null; // row removed meanwhile → its old spot

    if (s.loopQueue) {
      // ---- Loop queue: rows STAY in the queue. Move on from the playing row's position and wrap
      // round to the top. A video that didn't come from the queue (search, history, a pasted link)
      // joins the loop at the end — unless it failed for good, or the loop would retry it forever.
      if (!curRow && finished && !errorRef.current?.skip) await queueRepo.pushToEnd(finished);

      // Skip rows that can't play here (they stay queued). `seen` stops after one full lap, so a
      // loop made only of blocked videos can't spin forever.
      const seen = new Set();
      let row = await queueRepo.nextAfter(from);
      while (row && isBlocked(row)) {
        if (seen.has(row.id)) { row = null; break; }
        seen.add(row.id);
        notifySkipped(row);
        row = await queueRepo.nextAfter(row.position);
      }
      if (!row) { nothingLeft(seen.size > 0); return; }
      start(rowToVideo(row), { mode: 'play', auto, queueRow: { id: row.id, position: row.position } });
      return;
    }

    // ---- Not looping: the video that just played leaves the queue; carry on from WHERE it was
    // (the row after it), not from the top — playing the 3rd row continues with the 4th. Rows
    // above it still play afterwards (nextAfter wraps), nothing is lost. The new video stays in
    // the queue, marked "Playing", until it has played too.
    if (curRow) await queueRepo.remove(curRow.id);
    let row = await queueRepo.nextAfter(from);
    while (row && isBlocked(row)) {
      notifySkipped(row);
      await queueRepo.remove(row.id); // dropped, so this can't spin
      row = await queueRepo.nextAfter(row.position);
    }
    if (!row) { nothingLeft(false); return; }
    start(rowToVideo(row), { mode: 'play', auto, queueRow: { id: row.id, position: row.position } });
  }, [start, setStatus]);

  /** Play a row of the queue where it is (marked "Playing"); the row after it plays next. */
  const playFromQueue = useCallback(async (rowId) => {
    const s = settingsRef.current;
    const cur = queueRowRef.current;
    const row = await queueRepo.get(rowId);
    if (!row) return;
    // The row that's already on: just make sure it plays.
    if (cur?.id === row.id && !errorRef.current) {
      wantPlayingRef.current = true;
      try { ytRef.current?.playVideo?.(); } catch { /* not ready */ }
      openPlayer();
      return;
    }
    if (cur && !s.loopQueue) {
      // Loop off: the video it replaces has been played, so it leaves the queue.
      await queueRepo.remove(cur.id);
    } else if (s.loopQueue && !cur) {
      // Loop on: something playing from outside the queue (e.g. resumed) joins the loop.
      const finished = currentRef.current;
      if (finished && !errorRef.current?.skip) await queueRepo.pushToEnd(finished);
    }
    start(rowToVideo(row), { mode: 'play', queueRow: { id: row.id, position: row.position }, open: true });
  }, [start]);

  const playPrevious = useCallback(async () => {
    const yt = ytRef.current;
    const t = yt?.getCurrentTime?.() ?? 0;
    if (t > PREVIOUS_RESTART_SECONDS) { yt.seekTo(0, true); return; }
    const cur = currentRef.current;
    const visited = visitedBackRef.current;
    if (cur) visited.add(cur.id);

    // First walk back through what played this session, then further back through history.
    // `visited` keeps repeated presses moving backwards instead of bouncing between two videos.
    let target = null;
    while (!target && backRef.current.length) {
      const v = backRef.current.pop();
      if (!visited.has(v.id)) target = v;
    }
    if (!target) {
      const row = await historyRepo.latestBefore(historyCursorRef.current, visited);
      if (row) {
        historyCursorRef.current = row.playedAt;
        target = historyRowToVideo(row);
      }
    }
    if (!target) { notify.info('Nothing earlier in your history', { id: 'no-prev' }); return; }

    // The video you left goes to the top of the queue, and the earlier one on top of it as
    // "Playing" — so "Next" brings you straight back.
    if (cur) await queueRepo.putOnTop(cur);
    const row = await queueRepo.putOnTop(target);
    start({ ...target, startSeconds: 0 }, { mode: 'play', back: true, queueRow: row });
  }, [start]);

  const retry = useCallback(() => {
    if (!currentRef.current) return;
    // Keep the queue row (loop queue) so "Try again" doesn't lose the place in the loop.
    if (!ytRef.current) { start(currentRef.current, { queueRow: queueRowRef.current }); return; }
    // From where it stopped (a hiccup half-way), not from the start.
    let at = 0;
    try { at = Math.floor(ytRef.current.getCurrentTime?.() || 0); } catch { /* not ready */ }
    start({ ...currentRef.current, startSeconds: at || currentRef.current.startSeconds || 0 }, { mode: 'play', queueRow: queueRowRef.current });
  }, [start]);

  const skipAfterError = useCallback((video) => {
    notify.warning(`Skipped ${video.title}`, {
      detail: "It can't play here",
      action: { label: 'Open', onClick: () => window.open(watchUrl(video.id), '_blank', 'noopener,noreferrer') },
      id: 'skipped',
    });
    // Directly, no timer: hidden tabs throttle setTimeout (up to a minute). errorRef is already
    // set (setErr), so playNext knows not to loop this video back into the queue.
    playNextRef.current({ auto: true });
  }, []);

  // ---------- play / pause ----------
  const play = useCallback(() => {
    const yt = ytRef.current;
    if (!yt) return;
    wantPlayingRef.current = true;
    pausedEarlyRef.current = false;
    try { yt.playVideo(); } catch { /* not ready */ }
  }, []);

  const pause = useCallback(() => {
    wantPlayingRef.current = false;
    // Still loading: YouTube may ignore this pause and start anyway — handleState pauses it
    // again the moment it starts (once). Show "paused" right away.
    if (!startedRef.current && requestRef.current?.mode === 'play') {
      pausedEarlyRef.current = true;
      if (statusRef.current === 'loading') setStatus('paused');
    }
    try { ytRef.current?.pauseVideo?.(); } catch { /* not ready */ }
  }, [setStatus]);

  /** Space / K / the Play button. Pauses while playing, buffering or still loading. */
  const togglePlay = useCallback(() => {
    if (!ytRef.current) return;
    if (isPlayingStatus(statusRef.current)) pause();
    else play();
  }, [play, pause]);

  // ---------- sleep timer ----------
  /** @param {number | 'end' | null} choice minutes, 'end' (end of this video) or null (off) */
  const setSleepTimer = useCallback((choice) => {
    const next = makeSleep(choice);
    setSleep(next);
    notify.info(sleepSetText(next), { id: 'sleep' });
  }, [setSleep]);

  const sleepNow = useCallback((text) => {
    setSleep(null);
    pause();
    setNote({ kind: 'sleep', text });
  }, [setSleep, pause]);

  useEffect(() => {
    if (!sleep?.endsAt) return undefined;
    // A hidden tab may run this late (browsers throttle timers): the "playing" event and the
    // return to the tab check again, and "ended" won't start another video once it's due.
    const check = () => { if (sleepDue(sleepRef.current)) sleepNow('Sleep timer: paused. Press play to carry on.'); };
    const id = setTimeout(check, Math.max(0, sleep.endsAt - Date.now()) + 50);
    document.addEventListener('visibilitychange', check);
    return () => { clearTimeout(id); document.removeEventListener('visibilitychange', check); };
  }, [sleep, sleepNow]);

  // ---------- captions (C, or the CC button) ----------
  // A setting, so the choice carries on to the next videos and the next visit. The key, the
  // button and Settings only flip the setting; the effect below applies it to the video on now.
  const toggleCaptions = useCallback(() => {
    const on = !settingsRef.current.captions;
    settingsRef.current = { ...settingsRef.current, captions: on }; // pressed twice quickly: still flips
    settingsRepo.set('captions', on);
  }, []);
  // Apply the setting to the video on now — and again a little later. YouTube switches captions
  // on or off by itself a moment after a video starts or loads its captions (its own default,
  // muted playback…), and we can't read what it shows: getOption('captions', 'track') keeps its
  // first value and onApiChange doesn't fire for it (both checked in Edge). Without the second
  // look, the screen and the CC button disagree and the next press seems to do nothing.
  const captionTimersRef = useRef([]);
  const applyCaptions = useCallback((yt, { announce = false } = {}) => {
    captionTimersRef.current.forEach(clearTimeout);
    const on = !!settingsRef.current.captions;
    const still = () => !!settingsRef.current.captions === on && ytRef.current === yt;
    const once = () => {
      if (on) return showCaptions(yt, still);
      hideCaptions(yt);
      return Promise.resolve(true);
    };
    const first = once();
    captionTimersRef.current = CAPTIONS_AGAIN_MS.map((ms) => setTimeout(() => { if (still()) once(); }, ms));
    if (announce && on) first.then((has) => { if (!has && still()) flashOsd('No captions in this video'); });
  }, []);
  useEffect(() => () => captionTimersRef.current.forEach(clearTimeout), []);
  const appliedCaptionsRef = useRef(null);
  useEffect(() => {
    if (!loaded) return;
    const before = appliedCaptionsRef.current;
    appliedCaptionsRef.current = settings.captions;
    if (before === null || before === settings.captions) return; // at start: applied when a video plays
    flashOsd(settings.captions ? 'Captions on' : 'Captions off'); // right away; finding the track can take a second
    const yt = ytRef.current;
    if (yt && readyRef.current && currentRef.current) applyCaptions(yt, { announce: true });
  }, [loaded, settings.captions, applyCaptions]);

  // ---------- events from the iframe (refs keep the latest closures) ----------
  // Everything from "ended" to loadVideoById() runs straight from the player's postMessage event:
  // no setTimeout / requestAnimationFrame / requestIdleCallback on the way (rAF never runs in a
  // hidden tab), only IndexedDB reads/writes, which background tabs don't throttle.
  const advanceIfAllowed = useCallback(() => {
    // Personal player: by default the queue keeps going in a hidden or minimised tab.
    if (settingsRef.current.backgroundPlay) {
      playNextRef.current({ auto: true });
      return;
    }
    const visible = document.visibilityState === 'visible';
    // Only start scripted playback when the tab is visible and the player is on screen
    // (big, or as the floating mini player while a page is open).
    if (visible && inViewRef.current) {
      setPendingAdvance(false);
      playNextRef.current({ auto: true });
    } else {
      setPendingAdvance(true);
      setNote({ kind: 'pause', text: 'Queue paused. It continues when you come back.' });
    }
  }, []);

  const handleStateRef = useRef(() => {});
  handleStateRef.current = (code) => {
    const st = YT_STATE[code] ?? 'idle';
    setStatus(st);
    const req = requestRef.current;

    // Background safety net.
    if (code === 1) {
      const firstStart = !startedRef.current;
      startedRef.current = true;
      if (req && retryRef.current.videoId === req.video.id) retryRef.current.played = true;
      // Paused by the user while it was still loading, but YouTube started it anyway.
      if (firstStart && pausedEarlyRef.current && !wantPlayingRef.current) {
        pausedEarlyRef.current = false;
        try { ytRef.current?.pauseVideo?.(); } catch { /* not ready */ }
      }
      if (sleepDue(sleepRef.current)) sleepNow('Sleep timer: paused. Press play to carry on.');
    } else if (code === 0) wantPlayingRef.current = false;
    else if (code === 2) {
      // A pause after the video has played is the user's choice. A pause before it ever
      // started was the browser holding it back — treat it like unstarted / cued.
      if (startedRef.current) wantPlayingRef.current = false;
      else nudgePlay();
    } else if (code === -1 || code === 5) nudgePlay();

    if (st === 'playing') {
      setNote((n) => (n?.kind === 'info' || n?.kind === 'resume' || n?.kind === 'sleep' ? null : n));
      if (req && loggedTokenRef.current !== req.token) {
        loggedTokenRef.current = req.token;
        qualityStarted();
        const yt = ytRef.current;
        const duration = Math.round(yt?.getDuration?.() || 0);
        let video = req.video;
        if (duration && !video.durationSec && video.liveStatus !== 'live') {
          video = { ...video, durationSec: duration };
          setCurrent((c) => (c?.id === video.id ? { ...c, durationSec: duration } : c));
        }
        // Added without details (no API): the player knows the title and channel of what it plays.
        if (video.unresolved) {
          let data = null;
          try { data = yt?.getVideoData?.(); } catch { /* not ready */ }
          if (data?.title && (!data.video_id || data.video_id === video.id)) {
            const known = { title: data.title, channelTitle: data.author || video.channelTitle || '', unresolved: false };
            video = { ...video, ...known };
            setCurrent((c) => (c?.id === video.id ? { ...c, ...known } : c));
            queueRepo.applyDetails({ [video.id]: video });
          }
        }
        // YouTube resets the speed for every new video: keep the one the user chose.
        if (speedRef.current !== 1) { try { yt?.setPlaybackRate?.(speedRef.current); } catch { /* not ready */ } }
        // Captions follow the setting on every video (C / the CC button / Settings). YouTube
        // sometimes switches them on (or off) by itself; then the CC button would say "off" while
        // they show, so off means off — applied now and once more a moment later.
        applyCaptions(yt);
        const alreadyLogged = req.retry && lastLoggedIdRef.current === video.id;
        if (settingsRef.current.historyEnabled && !alreadyLogged && !req.quiet) historyRepo.upsert(video);
        lastLoggedIdRef.current = video.id;
      }
    }
    if (st === 'ended') {
      resumeStore.set(null);
      // Sleep timer: "end of this video", or the time ran out → don't start the next one.
      const sl = sleepRef.current;
      if (sl && (sl.atEnd || sleepDue(sl))) {
        setSleep(null);
        setNote({ kind: 'sleep', text: 'Sleep timer: stopped after this video.' });
        return;
      }
      if (settingsRef.current.autoplayNext) advanceIfAllowed();
      // Say why nothing follows, instead of just stopping.
      else setNote({ kind: 'info', text: 'Autoplay next is off. Press Next (N), or turn it on in Settings → Playback (or press A).' });
    }
  };

  const handleErrorRef = useRef(() => {});
  handleErrorRef.current = (code) => {
    const info = describePlayerError(code);
    if (code === 153) console.error('[Calmplay] Player error 153: the page is not sending a Referer. Check Referrer-Policy.');
    wantPlayingRef.current = false;
    const req = requestRef.current;
    const video = currentRef.current;

    // A hiccup in the last few seconds (YouTube sometimes can't load the final piece, e.g. after
    // a seek to the very end): the video is as good as finished. Carry on as if it ended, instead
    // of a retry that stalls on the same spot and only moves on after the stall check.
    if ((code === 5 || code === 'STALLED') && video && video.liveStatus !== 'live') {
      let at = 0;
      let length = 0;
      try { at = ytRef.current?.getCurrentTime?.() || 0; length = ytRef.current?.getDuration?.() || 0; } catch { /* not ready */ }
      if (length > 0 && at > 0 && length - at <= END_GRACE_S) {
        handleStateRef.current(0);
        return;
      }
    }

    // A hiccup, not a dead video (e.g. 5 = "HTML5 player error", often the network): quietly try
    // the same video once more from where it was, instead of stopping the whole queue there.
    const attempt = retryRef.current;
    if (!info.skip && info.canRetry && req && video && attempt.videoId === video.id && attempt.count < 1) {
      attempt.count += 1;
      let at = 0;
      try { at = Math.floor(ytRef.current?.getCurrentTime?.() || 0); } catch { /* not ready */ }
      start({ ...video, startSeconds: at || video.startSeconds || 0 }, { mode: 'play', auto: req.auto, back: true, queueRow: queueRowRef.current, retry: true });
      return;
    }

    // The next video, started by the app (not a tap), never got going even after the retry: on
    // phones that is the browser holding back a start without a tap — not a broken video. Wait
    // for a tap instead of skipping, which skipped through the whole queue one by one.
    if (code === 'STALLED' && req?.auto && !startedRef.current) {
      setStatus('paused');
      setNote({ kind: 'info', text: 'Tap play to start the next video.' });
      return;
    }

    setStatus('error');
    setErr({ code, ...info });
    // Refused for good (removed / not embeddable): mark its queue row so loop laps skip it
    // instead of trying again every time round.
    if (info.skip && queueRowRef.current) queueRepo.markUnplayable(queueRowRef.current.id);
    // Still can't play. Move on when the queue should keep going:
    //   a dead video (removed, not embeddable) that started on its own → skip it;
    //   a hiccup that failed twice → skip it if Autoplay next is on.
    //   never for a hiccup in a video that was already playing: on phones the connection drops
    //   for a moment, the screen locks… — moving on then "skipped to the next one half-way". It
    //   stays, with Try again (from where it was).
    const midway = !info.skip && attempt.videoId === video?.id && attempt.played;
    if (video && !midway && (info.skip ? req?.auto : settingsRef.current.autoplayNext)) skipAfterError(video);
  };

  const playNextRef = useRef(playNext);
  playNextRef.current = playNext;

  // ---------- visibility gate for a pending auto-advance ----------
  const pendingRef = useRef(false);
  pendingRef.current = pendingAdvance;
  useEffect(() => {
    const el = stageRef.current;
    let io;
    if (el && 'IntersectionObserver' in window) {
      io = new IntersectionObserver(([entry]) => {
        inViewRef.current = entry.intersectionRatio >= 0.5;
        if (inViewRef.current && pendingRef.current && document.visibilityState === 'visible') advanceIfAllowed();
      }, { threshold: [0, 0.5, 1] });
      io.observe(el);
    }
    const onVis = () => {
      if (document.visibilityState === 'visible' && pendingRef.current && inViewRef.current) advanceIfAllowed();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => { io?.disconnect(); document.removeEventListener('visibilitychange', onVis); };
  }, [advanceIfAllowed]);

  // Background play switched on while the queue was waiting: continue now.
  useEffect(() => {
    if (settings.backgroundPlay && pendingRef.current) advanceIfAllowed();
  }, [settings.backgroundPlay, advanceIfAllowed]);

  // Back in the tab: if a video should be playing but the browser left it unstarted, cued or
  // paused before it began, start it.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !wantPlayingRef.current) return;
      const yt = ytRef.current;
      if (!yt || !readyRef.current) return;
      let state;
      try { state = yt.getPlayerState?.(); } catch { return; }
      if (state !== 1 && state !== 3) {
        try { yt.playVideo(); } catch { /* not ready */ }
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // ---------- resume: save position while playing, continue on the next visit ----------
  // Saved to localStorage (resumeStore), not the settings table — see resumeStore.js.
  useEffect(() => {
    if (status !== 'playing') return undefined;
    const id = setInterval(() => {
      const yt = ytRef.current;
      const c = currentRef.current;
      const pos = Math.floor(yt?.getCurrentTime?.() || 0);
      if (c && pos > RESUME_MIN_SECONDS && c.liveStatus !== 'live') resumeStore.set({ video: c, positionSec: pos });
    }, RESUME_SAVE_EVERY_MS);
    return () => clearInterval(id);
  }, [status]);

  const restoredRef = useRef(false);
  useEffect(() => {
    if (!loaded || restoredRef.current) return;
    restoredRef.current = true;
    (async () => {
      const r = await resumeStore.load();
      // Opened via "Share → Calmplay" with a video link: that video wins over resume.
      if (looksLikeLink(SHARED_TEXT) || !r?.video || currentRef.current) return;
      const video = { ...r.video, startSeconds: r.positionSec };
      // In the queue like anything else that plays (in its row if it's queued, otherwise on top),
      // and not counted as a new play.
      const row = await queueRepo.findByVideoId(video.id);
      const queueRow = row ? { id: row.id, position: row.position } : await queueRepo.putOnTop(video);
      // Ready at the same place, waiting for play: opening the app streams nothing (no video data)
      // until you ask for it. Always so with the phone's Data Saver on.
      if (!settingsRef.current.resumeOnStart || navigator.connection?.saveData) {
        start(video, { mode: 'cue', queueRow, quiet: true });
        setNote({ kind: 'resume', text: 'Ready where you left off. Press play to continue.' });
        return;
      }
      // "Continue playing on reload" on: carry on right away. If the browser blocks sound on a fresh
      // page load, handleAutoplayBlocked plays it muted until the first click / key press.
      start(video, { mode: 'play', queueRow, quiet: true });
    })();
  }, [loaded, start]);

  // ---------- autoplay blocked (e.g. a reload with sound): play muted, sound on at first touch ----------
  const handleAutoplayBlockedRef = useRef(() => {});
  handleAutoplayBlockedRef.current = () => {
    const yt = ytRef.current;
    if (!yt || requestRef.current?.mode !== 'play') { setNote({ kind: 'info', text: 'Press play to start.' }); return; }
    try { yt.mute(); yt.playVideo(); } catch { /* not ready */ }
    mutedForAutoplayRef.current = true;
    setNote({ kind: 'muted', text: 'Playing without sound — click anywhere or press any key to turn it on.' });
  };
  const restoreSound = useCallback(() => {
    if (!mutedForAutoplayRef.current) return;
    mutedForAutoplayRef.current = false;
    try { ytRef.current?.unMute?.(); } catch { /* not ready */ }
    setNote((n) => (n?.kind === 'muted' ? null : n));
  }, []);
  // A tap, a key — or an earbud / media-key press (below): sound back on, output kept awake.
  const onGesture = useCallback(() => { primeKeepAlive(); restoreSound(); }, [restoreSound]);
  useEffect(() => {
    document.addEventListener('pointerdown', onGesture, true);
    document.addEventListener('keydown', onGesture, true);
    return () => {
      document.removeEventListener('pointerdown', onGesture, true);
      document.removeEventListener('keydown', onGesture, true);
    };
  }, [onGesture]);

  // Bluetooth earbuds / speakers: keep the sound output awake while a video loads, buffers or
  // plays (and briefly after), so the start of the next video isn't lost (audioKeepAlive.js).
  useEffect(() => {
    keepAwake(status === 'loading' || status === 'buffering' || status === 'playing');
  }, [status]);

  // ---------- keys work after clicking the video ----------
  // A click inside the YouTube player moves keyboard focus into its iframe, and from then on every
  // key went to YouTube (Space happened to work, T / N / H / arrows didn't). Right after such a
  // click, hand focus back to the player frame on our side — the click itself still reaches
  // YouTube normally — so all shortcuts keep working wherever you clicked.
  useEffect(() => {
    const reclaim = () => {
      const active = document.activeElement;
      const stage = stageRef.current;
      if (active?.tagName !== 'IFRAME' || !stage?.contains(active)) return;
      reportVideoClick(); // its ⚙ menu may be open now: nothing of ours takes the next click
      restoreSound(); // clicking the video counts as "first touch" too
      stage.focus({ preventScroll: true });
    };
    const onWindowBlur = () => setTimeout(reclaim, 0);
    window.addEventListener('blur', onWindowBlur);
    // Safety net: that blur never fires when the click into the video is ALSO what brings this
    // window back (e.g. coming back from another app by clicking straight on the video) — the
    // page had no focus to lose, and keys then stayed with YouTube for good: Shift + arrows,
    // T, N… "froze" after a while. So also look every 400 ms while the tab is visible.
    const id = setInterval(() => { if (document.visibilityState === 'visible') reclaim(); }, 400);
    return () => { window.removeEventListener('blur', onWindowBlur); clearInterval(id); };
  }, [restoreSound]);

  /** Where the video is: { duration, position, rate } in seconds, or null (not ready / live). */
  const getTimes = useCallback(() => {
    const yt = ytRef.current;
    if (!yt || !readyRef.current || currentRef.current?.liveStatus === 'live') return null;
    try {
      return { duration: yt.getDuration?.() || 0, position: yt.getCurrentTime?.() || 0, rate: yt.getPlaybackRate?.() || 1 };
    } catch { return null; }
  }, []);

  // ---------- lock screen, notification and media keys ----------
  // Earbuds (TWS: tap = play / pause, double = next, triple = previous), headphones, media keys,
  // the lock screen: each press counts like a tap on the app (sound back on if it was playing
  // muted, output kept awake), then does the same as the app's own buttons. Play while the queue
  // is waiting to move on (background play off) moves on, instead of replaying the old video.
  useMediaSession({
    current,
    status,
    actions: {
      play: () => {
        onGesture();
        if (pendingRef.current) { setPendingAdvance(false); playNextRef.current({ auto: false }); return; }
        play();
      },
      pause,
      next: () => { onGesture(); playNextRef.current({ auto: false }); },
      previous: () => { onGesture(); playPrevious(); },
      seekBy: (s) => { onGesture(); controls.seekBy(s); },
      seekTo: (s) => { onGesture(); controls.seekTo(s); },
      position: getTimes,
    },
  });

  // Clean up the player when the app unmounts (and under StrictMode's double-mount).
  useEffect(() => () => {
    try { ytRef.current?.destroy?.(); } catch { /* already gone */ }
    ytRef.current = null;
    readyRef.current = false;
  }, []);

  const value = useMemo(() => ({
    current, status, error, note, quality: quality.height, pendingAdvance, queueRow, queueRowId, sleep,
    hostRef, stageRef,
    playNow, playNext, playPrevious, playFromQueue, retry, togglePlay, pause, setSleepTimer, toggleCaptions, getTimes,
    ...controls,
    dismissNote: () => setNote(null),
    skip: () => playNext({ auto: false }),
    reset: () => {
      requestRef.current = null;
      currentRef.current = null;
      wantPlayingRef.current = false;
      errorRef.current = null;
      queueRowRef.current = null;
      setQueueRowState(null);
      queueRepo.setPlaying(null);
      backRef.current = [];
      historyCursorRef.current = null;
      visitedBackRef.current = new Set();
      setSleep(null);
      resetQuality();
      setCurrent(null); setStatus('idle'); setError(null); setNote(null); setPendingAdvance(false);
      try { ytRef.current?.stopVideo?.(); } catch { /* */ }
    },
  }), [current, status, error, note, quality.height, pendingAdvance, queueRow, queueRowId, sleep, playNow, playNext, playPrevious, playFromQueue, retry, togglePlay, pause, setSleepTimer, toggleCaptions, getTimes, controls, setSleep, setStatus, resetQuality]);

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used inside <PlayerProvider>');
  return ctx;
}
