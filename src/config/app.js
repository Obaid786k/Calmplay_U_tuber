// Every tunable number and name lives here. Change the app name only in APP_NAME.
export const APP_NAME = 'Calmplay';
export const APP_VERSION = '1.0.0';

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';
export const API_TIMEOUT_MS = 12_000;

// Privacy-enhanced player host. Playback, autoplay-after-click and error codes behave the same.
export const PLAYER_HOST = 'https://www.youtube-nocookie.com';
export const IFRAME_API_URL = 'https://www.youtube.com/iframe_api';
export const IFRAME_API_TIMEOUT_MS = 10_000;

export const MAX_QUEUE = 200;
export const MAX_LINKS_PER_PASTE = 25;
export const RETENTION_DAYS = 30;
export const RECENT_SEARCHES_MAX = 10;
export const RECENT_PLAYED_MAX = 20; // rows in the panel's "Recent" tab
export const SEARCH_MIN_CHARS = 2;
export const RESUME_SAVE_EVERY_MS = 5_000;
export const RESUME_MIN_SECONDS = 10;
export const PREVIOUS_RESTART_SECONDS = 5;
export const PRUNE_EVERY_MS = 6 * 60 * 60 * 1000;

export const THEME_STORAGE_KEY = 'calmplay-theme';

// Focus mode (T): the top bar's controls fade after this long without the mouse moving.
export const FOCUS_IDLE_MS = 2500;
// …but first the video frame stops catching the mouse for this long: a mouse still moving over
// the video then reaches the app and keeps the controls up (no flicker while you move).
export const FOCUS_ARM_MS = 400;

// Floating mini player (shown while the History or Settings page is open).
export const MINI_PLAYER = {
  width: 360,             // px on screens ≥ phoneBreakpoint
  phoneWidthVw: 0.6,      // 60vw below it
  phoneBreakpoint: 768,
  barHeight: 36,          // drag bar above the video
  margin: 24,             // default distance from the right / bottom edge
  phoneNavGap: 12,        // phones: gap above the bottom nav bar
  edgeGap: 12,            // dragging keeps the whole player this far inside the window
  storageKey: 'calmplay-mini-pos',
  flipMs: 280,
};

export const DEFAULT_SETTINGS = {
  theme: 'dark', // dark | light | dim | system
  displayName: 'Crockcroch',
  autoplayNext: true,
  backgroundPlay: true, // keep the queue going while the tab is hidden / minimised
  showSuggestions: false, // "Up next for you" under the player; hidden = bigger player
  resumeOnStart: true,    // on reload, the last video carries on playing from where it was
  loopQueue: false,
  repeatOne: false,
  autoSubmitPaste: true,
  regionCode: guessRegion(),
  safeSearch: 'moderate', // moderate | strict
  historyEnabled: true,
  reduceMotion: 'system', // system | on
  leftRail: true,
  rightPanel: true,
  panelView: 'queue', // queue | recent | search  (History and Settings are pages)
  resume: null, // { video, positionSec }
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
