import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { loadYouTubeIframeApi } from '@/lib/youtubeIframeApi';
import { PLAYER_HOST, PREVIOUS_RESTART_SECONDS, RESUME_MIN_SECONDS, RESUME_SAVE_EVERY_MS } from '@/config/app';
import { queueRepo, rowToVideo } from '@/features/queue/queueRepo';
import { historyRepo, historyRowToVideo } from '@/features/history/historyRepo';
import { settingsRepo, useSettings } from '@/features/settings/settingsRepo';
import { describePlayerError } from '@/features/player/playerErrors';
import { notify } from '@/lib/notify';
import { looksLikeLink, watchUrl } from '@/lib/youtubeUrl';
import { SHARED_TEXT } from '@/features/ui/shareTarget';

const PlayerContext = createContext(null);

const YT_STATE = { '-1': 'unstarted', 0: 'ended', 1: 'playing', 2: 'paused', 3: 'buffering', 5: 'cued' };
const BACK_STACK_MAX = 50;
// A video we asked to play that still hasn't started after this long is treated like a hiccup
// (one retry, then move on). Only checked while the tab is visible — see armStallCheck.
const STALL_MS = 12_000;
// Playback speeds offered by Shift + arrow keys (YouTube's own steps).
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

/** Queue rows the embedded player can never play. */
const isBlocked = (row) => row.embeddable === false || row.liveStatus === 'upcoming';

/**
 * Owns the one YouTube player for the whole app and everything about playback:
 * what is current, auto-advance, loop / repeat, history logging and resume.
 */
export function PlayerProvider({ children }) {
  const { settings, loaded } = useSettings();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [current, setCurrent] = useState(null);       // VideoSummary + startSeconds
  const [status, setStatus] = useState('idle');       // idle | loading | playing | paused | buffering | ended | cued | error
  const [error, setError] = useState(null);           // { code, ...describePlayerError }
  const [note, setNote] = useState(null);             // calm inline note under the player
  const [pendingAdvance, setPendingAdvance] = useState(false);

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
  const errorRef = useRef(null);
  errorRef.current = error;
  // Errors are mirrored into errorRef immediately (not only on the next render): the advance
  // path runs straight from player events, often in a hidden tab, before React re-renders.
  const setErr = useCallback((err) => { errorRef.current = err; setError(err); }, []);

  // Background safety net: do we expect the loaded video to be playing?
  const wantPlayingRef = useRef(false);  // true after loadVideoById (play); false on cue, ended, pause, error
  const startedRef = useRef(false);      // the wanted video reached "playing" at least once
  const nudgedTokenRef = useRef(null);   // the request we already nudged with playVideo() (once each)
  // Player hiccups (e.g. error 5): one quiet retry per video before giving up / moving on.
  const retryRef = useRef({ videoId: null, count: 0 });
  const lastLoggedIdRef = useRef(null);  // a retry of the same video must not count as a new play
  const speedRef = useRef(1);            // chosen playback speed, kept for the next videos too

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

  // ---------- low-level: talk to the iframe ----------
  const applyRequest = useCallback(() => {
    const req = requestRef.current;
    const yt = ytRef.current;
    if (!req || !yt || !readyRef.current) return;
    const args = { videoId: req.video.id, startSeconds: req.video.startSeconds || 0 };
    startedRef.current = false;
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

  const ensurePlayer = useCallback(async () => {
    if (ytRef.current || !hostRef.current) return;
    try {
      const YT = await loadYouTubeIframeApi();
      if (ytRef.current || !hostRef.current) return;
      // The API replaces the node it is given, so hand it a child React doesn't own.
      const mount = document.createElement('div');
      hostRef.current.replaceChildren(mount);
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
          onReady: () => { readyRef.current = true; applyRequest(); },
          onStateChange: (e) => handleStateRef.current(e.data),
          onError: (e) => handleErrorRef.current(e.data),
          onAutoplayBlocked: () => handleAutoplayBlockedRef.current(),
          // Speed changed in YouTube's own ⚙ menu: remember it too, so Shift + arrows step on
          // from there and the next video keeps it.
          onPlaybackRateChange: (e) => { if (typeof e.data === 'number' && e.data > 0) speedRef.current = e.data; },
        },
      });
    } catch {
      wantPlayingRef.current = false;
      setStatus('error');
      setErr({ code: 'YT_API_LOAD_FAILED', ...describePlayerError('YT_API_LOAD_FAILED') });
    }
  }, [applyRequest, setErr]);

  // ---------- start a video ----------
  const start = useCallback((video, { mode = 'play', auto = false, back = false, queueRow = null, retry = false, quiet = false } = {}) => {
    tokenRef.current += 1;
    const token = tokenRef.current;
    if (retryRef.current.videoId !== video.id) retryRef.current = { videoId: video.id, count: 0 };
    queueRowRef.current = queueRow;
    setQueueRowState(queueRow);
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
    setStatus(mode === 'cue' ? 'cued' : 'loading');
    if (ytRef.current && readyRef.current) applyRequest();
    else ensurePlayer();
  }, [applyRequest, ensurePlayer, setErr]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Play a video directly (Recent, History, search, Popular, a pasted link). It goes on TOP of
   * the queue marked "Playing" — the queue always shows what's on and what follows it — and the
   * queue carries on from there when it ends. Already queued → it's moved to the top, not doubled.
   */
  const playNow = useCallback(async (video) => {
    if (currentRef.current?.id === video.id && status !== 'error') {
      wantPlayingRef.current = true;
      try { ytRef.current?.playVideo?.(); } catch { /* not ready */ }
      return;
    }
    const cur = queueRowRef.current;
    // Loop off: the video it replaces has been played, so it leaves the queue.
    if (cur && !settingsRef.current.loopQueue) await queueRepo.remove(cur.id);
    const row = await queueRepo.putOnTop(video);
    start(video, { mode: 'play', queueRow: row });
  }, [start, status]);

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

    if (s.loopQueue) {
      // ---- Loop queue: rows STAY in the queue. Move on from the playing row's position and wrap
      // round to the top. A video that didn't come from the queue (search, history, a pasted link)
      // joins the loop at the end — unless it failed for good, or the loop would retry it forever.
      const cur = queueRowRef.current;
      const curRow = cur ? await queueRepo.get(cur.id) : null;
      if (!curRow && finished && !errorRef.current?.skip) await queueRepo.pushToEnd(finished);
      const from = curRow ? curRow.position : cur ? cur.position : null; // row removed meanwhile → its old spot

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
    const cur = queueRowRef.current;
    if (cur) await queueRepo.remove(cur.id);
    let row = await queueRepo.nextAfter(cur ? cur.position : null);
    while (row && isBlocked(row)) {
      notifySkipped(row);
      await queueRepo.remove(row.id); // dropped, so this can't spin
      row = await queueRepo.nextAfter(row.position);
    }
    if (!row) { nothingLeft(false); return; }
    start(rowToVideo(row), { mode: 'play', auto, queueRow: { id: row.id, position: row.position } });
  }, [start]);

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
    start(rowToVideo(row), { mode: 'play', queueRow: { id: row.id, position: row.position } });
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
    start({ ...currentRef.current }, { mode: 'play', queueRow: queueRowRef.current });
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
    if (code === 1) startedRef.current = true;
    else if (code === 0) wantPlayingRef.current = false;
    else if (code === 2) {
      // A pause after the video has played is the user's choice. A pause before it ever
      // started was the browser holding it back — treat it like unstarted / cued.
      if (startedRef.current) wantPlayingRef.current = false;
      else nudgePlay();
    } else if (code === -1 || code === 5) nudgePlay();

    if (st === 'playing') {
      setNote((n) => (n?.kind === 'info' || n?.kind === 'resume' ? null : n));
      if (req && loggedTokenRef.current !== req.token) {
        loggedTokenRef.current = req.token;
        const yt = ytRef.current;
        const duration = Math.round(yt?.getDuration?.() || 0);
        let video = req.video;
        if (duration && !video.durationSec && video.liveStatus !== 'live') {
          video = { ...video, durationSec: duration };
          setCurrent((c) => (c?.id === video.id ? { ...c, durationSec: duration } : c));
        }
        // YouTube resets the speed for every new video: keep the one the user chose.
        if (speedRef.current !== 1) { try { yt?.setPlaybackRate?.(speedRef.current); } catch { /* not ready */ } }
        const alreadyLogged = req.retry && lastLoggedIdRef.current === video.id;
        if (settingsRef.current.historyEnabled && !alreadyLogged && !req.quiet) historyRepo.upsert(video);
        lastLoggedIdRef.current = video.id;
      }
    }
    if (st === 'ended') {
      settingsRepo.set('resume', null);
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

    setStatus('error');
    setErr({ code, ...info });
    // Refused for good (removed / not embeddable): mark its queue row so loop laps skip it
    // instead of trying again every time round.
    if (info.skip && queueRowRef.current) queueRepo.markUnplayable(queueRowRef.current.id);
    // Still can't play. Move on when the queue should keep going:
    //   a dead video (removed, not embeddable) that started on its own → skip it;
    //   a hiccup that failed twice → skip it if Autoplay next is on.
    if (video && (info.skip ? req?.auto : settingsRef.current.autoplayNext)) skipAfterError(video);
  };

  const playNextRef = useRef(playNext);
  playNextRef.current = playNext;

  // ---------- visibility gate for a pending auto-advance ----------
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
  const pendingRef = useRef(false);
  pendingRef.current = pendingAdvance;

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

  // ---------- resume: save position while playing, cue it on next visit ----------
  useEffect(() => {
    if (status !== 'playing') return undefined;
    const id = setInterval(() => {
      const yt = ytRef.current;
      const c = currentRef.current;
      const pos = Math.floor(yt?.getCurrentTime?.() || 0);
      if (c && pos > RESUME_MIN_SECONDS && c.liveStatus !== 'live') settingsRepo.set('resume', { video: c, positionSec: pos });
    }, RESUME_SAVE_EVERY_MS);
    return () => clearInterval(id);
  }, [status]);

  const restoredRef = useRef(false);
  useEffect(() => {
    if (!loaded || restoredRef.current) return;
    restoredRef.current = true;
    // Opened via "Share → Calmplay" with a video link: that video wins over resume.
    const openedWithLink = looksLikeLink(SHARED_TEXT);
    const r = settings.resume;
    if (openedWithLink || !r?.video) return;
    const video = { ...r.video, startSeconds: r.positionSec };
    if (settings.resumeOnStart === false) {
      start(video, { mode: 'cue' });
      setNote({ kind: 'resume', text: 'Resume where you left off. Press play to continue.' });
      return;
    }
    // Carry on playing, shown in the queue as "Playing" like anything else that plays (in its row
    // if it's queued, otherwise on top). Not counted as a new play. If the browser blocks sound on
    // a fresh page load, handleAutoplayBlocked plays it muted until the first click / key press.
    (async () => {
      const row = await queueRepo.findByVideoId(video.id);
      const queueRow = row ? { id: row.id, position: row.position } : await queueRepo.putOnTop(video);
      start(video, { mode: 'play', queueRow, quiet: true });
    })();
  }, [loaded, settings.resume, settings.resumeOnStart, start]);

  // ---------- autoplay blocked (e.g. a reload with sound): play muted, sound on at first touch ----------
  const mutedForAutoplayRef = useRef(false);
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
  useEffect(() => {
    document.addEventListener('pointerdown', restoreSound, true);
    document.addEventListener('keydown', restoreSound, true);
    return () => {
      document.removeEventListener('pointerdown', restoreSound, true);
      document.removeEventListener('keydown', restoreSound, true);
    };
  }, [restoreSound]);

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

  // Clean up the player when the app unmounts (and under StrictMode's double-mount).
  useEffect(() => () => {
    try { ytRef.current?.destroy?.(); } catch { /* already gone */ }
    ytRef.current = null;
    readyRef.current = false;
  }, []);

  const getCurrentTime = useCallback(() => ytRef.current?.getCurrentTime?.() ?? 0, []);

  /** Copy a YouTube link to the current video (with the current time once past 5s). Button + "C". */
  const copyLink = useCallback(async () => {
    const c = currentRef.current;
    if (!c) return;
    const t = Math.floor(ytRef.current?.getCurrentTime?.() ?? 0);
    const url = watchUrl(c.id, t > 5 ? t : 0);
    try {
      await navigator.clipboard.writeText(url);
      notify.success('Link copied', { id: 'copied' });
    } catch {
      notify.warning("Couldn't copy the link", { detail: url, id: 'copied' });
    }
  }, []);
  /** 0–9 keys: jump to 0%…90% of the video, like YouTube (not for live streams). */
  const seekToFraction = useCallback((fraction) => {
    const yt = ytRef.current;
    if (!yt || !readyRef.current || currentRef.current?.liveStatus === 'live') return;
    try {
      const d = yt.getDuration?.() || 0;
      if (d > 0) yt.seekTo(Math.min(d - 0.5, d * fraction), true);
    } catch { /* not ready */ }
  }, []);

  /** Shift + arrows: one speed step faster (+1) or slower (−1). Kept for the next videos too. */
  const changeSpeed = useCallback((step) => {
    const yt = ytRef.current;
    if (!yt || !readyRef.current || !currentRef.current) return;
    let speeds = SPEEDS;
    try { const offered = yt.getAvailablePlaybackRates?.(); if (offered?.length) speeds = offered; } catch { /* default list */ }
    // Live streams (and a few videos) only play at normal speed: say so instead of pretending.
    if (speeds.length <= 1) { notify.info('This video only plays at normal speed', { id: 'speed' }); return; }
    let now = speedRef.current;
    try { now = yt.getPlaybackRate?.() ?? now; } catch { /* keep ours */ }
    const i = speeds.indexOf(now) >= 0 ? speeds.indexOf(now) : speeds.indexOf(1);
    const next = speeds[Math.min(speeds.length - 1, Math.max(0, i + step))];
    speedRef.current = next;
    try { yt.setPlaybackRate(next); } catch { /* not ready */ }
    notify.info(next === 1 ? 'Speed: normal' : `Speed: ${next}×`, { id: 'speed' });
  }, []);

  /** ↑ / ↓: volume in steps of 5%. Up while muted turns the sound back on first. */
  const changeVolume = useCallback((step) => {
    const yt = ytRef.current;
    if (!yt || !readyRef.current || !currentRef.current) return;
    mutedForAutoplayRef.current = false;
    try {
      let v = yt.getVolume?.() ?? 100;
      if (yt.isMuted?.()) {
        if (step < 0) { notify.info('Muted', { id: 'volume' }); return; }
        yt.unMute();
      }
      v = Math.max(0, Math.min(100, Math.round((v + step) / 5) * 5));
      yt.setVolume(v);
      if (v === 0) yt.mute();
      notify.info(v === 0 ? 'Muted' : `Volume ${v}%`, { id: 'volume' });
    } catch { /* not ready */ }
  }, []);

  /** M: sound off / on. */
  const toggleMute = useCallback(() => {
    const yt = ytRef.current;
    if (!yt || !readyRef.current || !currentRef.current) return;
    mutedForAutoplayRef.current = false;
    try {
      if (yt.isMuted?.()) { yt.unMute(); notify.info(`Sound on · ${yt.getVolume?.() ?? 100}%`, { id: 'volume' }); }
      else { yt.mute(); notify.info('Muted', { id: 'volume' }); }
    } catch { /* not ready */ }
  }, []);

  /** ← / →: 5 seconds back / forward (not in live streams). */
  const seekBy = useCallback((seconds) => {
    const yt = ytRef.current;
    if (!yt || !readyRef.current || currentRef.current?.liveStatus === 'live') return;
    try {
      const d = yt.getDuration?.() || 0;
      const t = (yt.getCurrentTime?.() || 0) + seconds;
      yt.seekTo(Math.max(0, d ? Math.min(d - 0.5, t) : t), true);
    } catch { /* not ready */ }
  }, []);

  /** F: the video full screen (and back). Works from the big player and the mini player. */
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) { document.exitFullscreen?.().catch(() => {}); return; }
    const stage = stageRef.current;
    if (!stage || !currentRef.current) return;
    stage.requestFullscreen?.().catch(() => notify.warning("Couldn't go full screen", { id: 'fullscreen' }));
  }, []);

  const togglePlay = useCallback(() => {
    const yt = ytRef.current;
    if (!yt) return;
    if (status === 'playing') {
      wantPlayingRef.current = false;
      yt.pauseVideo();
    } else {
      wantPlayingRef.current = true;
      yt.playVideo();
    }
  }, [status]);

  const value = useMemo(() => ({
    current, status, error, note, pendingAdvance, queueRow, queueRowId,
    hostRef, stageRef,
    playNow, playNext, playPrevious, playFromQueue, retry, togglePlay, getCurrentTime, copyLink,
    seekToFraction, changeSpeed, toggleFullscreen, changeVolume, toggleMute, seekBy,
    pause: () => { wantPlayingRef.current = false; try { ytRef.current?.pauseVideo?.(); } catch { /* not ready */ } },
    dismissNote: () => setNote(null),
    skip: () => playNext({ auto: false }),
    reset: () => {
      requestRef.current = null;
      currentRef.current = null;
      wantPlayingRef.current = false;
      errorRef.current = null;
      queueRowRef.current = null;
      setQueueRowState(null);
      backRef.current = [];
      historyCursorRef.current = null;
      visitedBackRef.current = new Set();
      setCurrent(null); setStatus('idle'); setError(null); setNote(null); setPendingAdvance(false);
      try { ytRef.current?.stopVideo?.(); } catch { /* */ }
    },
  }), [current, status, error, note, pendingAdvance, queueRow, queueRowId, playNow, playNext, playPrevious, playFromQueue, retry, togglePlay, getCurrentTime, copyLink, seekToFraction, changeSpeed, toggleFullscreen, changeVolume, toggleMute, seekBy]);

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used inside <PlayerProvider>');
  return ctx;
}
