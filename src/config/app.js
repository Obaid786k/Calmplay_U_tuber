// Every tunable number and name lives here. Change the app name only in APP_NAME.
export const APP_NAME = 'Calmplay';
export const APP_VERSION = '1.0.0';

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';
export const API_TIMEOUT_MS = 12_000;

// Privacy-enhanced player host. Playback, autoplay-after-click and error codes behave the same.
export const PLAYER_HOST = 'https://www.youtube-nocookie.com';
export const IFRAME_API_URL = 'https://www.youtube.com/iframe_api';
export const IFRAME_API_TIMEOUT_MS = 10_000;

export const MAX_QUEUE = 50; // videos waiting in the queue; more are refused with a message
export const MAX_LINKS_PER_PASTE = 25;
export const MAX_PLAYLIST_ITEMS = 500;  // videos in one of your playlists
export const MAX_PLAYLISTS = 200;
export const MAX_NOTE_CHARS = 2000;      // one note's text
export const MAX_NOTE_TOPIC_CHARS = 60;
export const WATCH_FLUSH_MS = 15_000;      // Stats: how often the watch time is written while playing
export const WATCH_MAX_STEP_S = 90;        // …and the most one write may add (a sleeping laptop isn't watching)
// History and the queue stay until you delete them. YouTube's developer policy only lets an app
// keep YouTube details (titles, channel names…) for 30 days without refreshing them, so older
// rows are refreshed from the API — and, if that can't happen in time, shown as "YouTube video"
// until it can. See lib/freshness.js.
export const DETAILS_MAX_AGE_DAYS = 30;
export const DETAILS_REFRESH_AFTER_DAYS = 25; // refresh a little early, so nothing reaches 30
export const SEARCHES_KEEP_DAYS = 30;          // recent searches (your own words) still expire
export const RECENT_SEARCHES_MAX = 10;
export const RECENT_PLAYED_MAX = 20; // rows in the panel's "Recent" tab
// Suggestions (Similar videos, Mix for you) look at this many of the latest videos in your history, so
// they stay quick however long it gets. Older ones stay in History; only the suggestions skip them.
export const MIX_HISTORY_MAX = 10_000;
export const SEARCH_MIN_CHARS = 2;
export const RESUME_SAVE_EVERY_MS = 5_000;
export const RESUME_MIN_SECONDS = 10;
export const PREVIOUS_RESTART_SECONDS = 5;
export const PRUNE_EVERY_MS = 6 * 60 * 60 * 1000; // how often the upkeep below runs

export const THEME_STORAGE_KEY = 'calmplay-theme';

// Parts of the app that can be switched off while they're not ready.
export const FEATURES = {
  // Video suggestions — "Up next for you" under the player and "Popular right now" under the empty
  // player. Off for now: they only had the mock API's sample videos (/trending). With false the
  // app never calls /trending. Set to true once real suggestions are wired up.
  suggestions: false,
};

// Cinema mode (T): the cinema bars fade after this long without the mouse moving (the default of
// the "Hide the cursor after" setting; never while paused).
export const FOCUS_IDLE_MS = 2500;
export const CINEMA = {
  hideAfterChoices: [1500, 2500, 5000], // Settings → Cinema mode → "Hide the cursor after"
  // Ambient glow around the screen (glowEngine.js), from YouTube's stills of the video.
  // Tune here:
  glow: {
    cols: 12, rows: 6,              // colour grid (the canvas CSS stretches and blurs)
    sampleW: 96, sampleH: 48,       // each still is read at this size (8 × 8 px per cell)
    anchors: [0.25, 0.5, 0.75],     // where YouTube's three stills sit in the video
    tau: 1.6,                       // s: how fast the light follows the picture (smoothing)
    tauSeek: 0.3,                   // s: …right after a seek (for seekEaseMs)
    tauReduced: 4,                  // s: …with reduced motion
    seekJump: 1.2,                  // s: a time jump bigger than this is a seek
    seekEaseMs: 800,
    resyncMs: 250,                  // how often the time is read from the player
    live: 1,                        // 0–1 breathing strength (0 on low-end devices / reduced motion)
    breathL: 0.03, breathC: 0.08,   // breathing: ± lightness, ± colour
    breathMin: 2.6, breathMax: 4.6, // s: breathing period range (each cell its own)
    minL: 0.16, maxL: 0.95,         // lightness clamp: the glow never dies or burns out
    intensityRange: 0.25,           // brighter picture → up to this much stronger glow
    fps: { desktop: { normal: 60 }, tablet: { normal: 60, low: 30 }, phone: { normal: 30 }, lowEnd: 24 },
  },
  letterbox: 0.07,        // film look: each black bar is 7 % of the picture's height
};

/*
  ⚠ POLICY_REVIEW — features that probably break YouTube's API policies (no overlays on / changes
  to the embedded player). Built on purpose for now, each behind a setting,
  to be decided before a public release. Settings → Cinema mode marks them with a warning.
    · cinemaFilmLook  — colour grade (CSS filter) on the player + vignette and grain drawn over it
    · cinemaLetterbox — black bars drawn over the top and bottom of the picture
    · full-screen progress hairline over the picture (PlayerStage → FullscreenProgress)
  Set POLICY_SAFE to true to switch all of them off at once (the settings then stay hidden).
*/
export const POLICY_SAFE = false;
// …but first the video frame stops catching the mouse for this long: a mouse still moving over
// the video then reaches the app and keeps the controls up (no flicker while you move).
export const FOCUS_ARM_MS = 400;
// Every view (normal, cinema, full screen, mini), mouse only, while a video plays: the video frame
// lets go of a resting mouse this soon (cinema's own bars stay until FOCUS_IDLE_MS / the setting).
// To YouTube the mouse has left the player, so its own control bar (the red progress line) hides
// sooner than its built-in ~3 s. Any move brings it back (useFocusChrome).
export const FOCUS_RELEASE_MS = 200;
// …but not after a click that may have opened YouTube's own ⚙ menu: until this long after the last
// click in the video, clicks there are all YouTube's (features/player/videoClicks.js).
export const VIDEO_MENU_HOLD_MS = 20_000;

// Floating mini player (shown while the History or Settings page is open).
export const MINI_PLAYER = {
  width: 360,             // px on screens ≥ phoneBreakpoint
  phoneWidthVw: 0.6,      // 60vw below it
  phoneBreakpoint: 768,
  barHeight: 36,          // drag bar above the video
  barHeightTouch: 44,     // …on touch screens (its buttons are 40px there)
  margin: 24,             // default distance from the right / bottom edge
  phoneNavGap: 12,        // phones: gap above the bottom nav bar
  edgeGap: 12,            // dragging keeps the whole player this far inside the window
  storageKey: 'calmplay-mini-pos',
  flipMs: 280,
  // Phones (< phoneBreakpoint): the mini player is a bar docked above the bottom bar, like the
  // YouTube / Spotify apps — the video on its left, title + channel, play/pause and close.
  dockGap: 8,             // px from the screen's sides and above the bottom bar
  dockHeight: 64,         // px (Material list-item height; the video is 16:9 inside it)
  swipePx: 56,            // phones: swipe the mini player this far up (big player) or down (close)
  swipeSpeed: 0.6,        // …or flick it faster than this (px per ms)
  // Touch screens, on the video itself: swipe up = full screen, swipe down = leave it. Taps there
  // belong to YouTube, so this only catches the finger once YouTube's own controls have hidden.
  videoSwipeIdleMs: 3000, // that long after the last touch on the video, while it plays
  videoSwipePx: 50,       // swipe this far…
};

// Phones and tablets: the side panel (queue, recent, chapters, notes) is a bottom sheet.
export const SHEET = {
  breakpoint: 1024,       // below this width (from here up it's a column beside the player; same as index.css)
  closePx: 110,           // drag the handle down this far to close it…
  closeSpeed: 0.6,        // …or flick it (px per ms)
};

export const DEFAULT_SETTINGS = {
  theme: 'dark', // dark | light | dim | aurora | paper
  displayName: '',       // empty → the avatar shows a person icon
  autoplayNext: true,
  queueAddMode: 'next', // next = added videos go to the top (under the playing one; newest plays next) | end = at the end
  backgroundPlay: true, // keep the queue going while the tab is hidden / minimised
  showSuggestions: false, // "Similar videos" opened under the player; closed = bigger player
  resumeOnStart: false,   // reopening: the last video waits, ready where it was (on = it plays by itself, using data)
  confirmBeforeReload: false, // installed app only: ask "Reload?" before it reloads / closes while a video is on
  pullToRefresh: false,   // installed app only: pulling the page down from the top reloads it (off = never)
  loopQueue: false,
  repeatOne: false,
  captions: false,        // captions on every video (C, or the CC button)
  autoSubmitPaste: true,
  regionCode: guessRegion(),
  safeSearch: 'moderate', // moderate | strict
  historyEnabled: true,
  reduceMotion: 'system', // system | on
  rightPanel: true,
  panelView: 'queue', // queue | recent | search  (History and Settings are pages)
  chaptersSync: true,     // the Chapters panel follows the video (highlight + scroll)
  chaptersLayout: 'bar',  // with Chapters or Notes open: bar = queue folded into a bar below | split = half and half
  statsEnabled: true,      // count watch time for Stats (on this device only; off while history is off too)
  cinemaAmbient: 'bright', // cinema mode's light around the screen: off | soft | bright
  cinemaGrain: true,       // a faint film grain on the dark room (never on the video)
  cinemaHideAfter: 2500,   // ms without the mouse moving before the cinema logo and cursor fade
  cinemaFilmLook: true,    // ⚠ POLICY_REVIEW: colour grade + vignette + grain ON the picture
  cinemaLetterbox: false,  // ⚠ POLICY_REVIEW: letterbox bars over the picture
  // (The "continue where you left off" position is not a setting: see player/resumeStore.js.)
};

/** Two-letter country from the browser language: "en-GB" → GB, "de" → DE, "zh-Hant-TW" → TW. */
function guessRegion() {
  try {
    const tag = navigator.language || 'en-US';
    if (typeof Intl !== 'undefined' && Intl.Locale) {
      const loc = new Intl.Locale(tag);
      const region = loc.region || loc.maximize().region;
      if (/^[A-Z]{2}$/.test(region || '')) return region;
    }
    const part = tag.split('-').slice(1).find((p) => /^[A-Za-z]{2}$/.test(p));
    return part ? part.toUpperCase() : 'US';
  } catch {
    return 'US';
  }
}

export const REGIONS = [
  ['IN', 'India'], ['US', 'United States'], ['GB', 'United Kingdom'], ['CA', 'Canada'],
  ['AU', 'Australia'], ['DE', 'Germany'], ['FR', 'France'], ['JP', 'Japan'],
  ['BR', 'Brazil'], ['AE', 'United Arab Emirates'], ['SG', 'Singapore'],
];
