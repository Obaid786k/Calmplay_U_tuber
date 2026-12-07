# Calmplay — frontend

A calm, queue-first video player. Paste YouTube links to play or queue them, search, keep a history — all on your device. Installable as an app (PWA).

**Stack:** React 19 · Vite 8 · Tailwind CSS v4 · TanStack Query · Dexie (IndexedDB) · dnd-kit · sonner · vite-plugin-pwa. Plain JavaScript.

## Run it

Needs **Node.js 22+**.

```bash
npm install
npm start          # mock API on :4000 + app on http://localhost:5173
```

Other scripts:

| Script | What it does |
|---|---|
| `npm run dev` | App only (expects an API on :4000) |
| `npm run mock:api` | Mock API only |
| `npm run build` | Production build into `dist/` (includes the service worker) |
| `npm run preview` | Serve the production build on :4173 (proxies `/api` to :4000) |
| `npm test` | Unit tests (link parsing, formatting, queue/history storage, 30-day cleanup) |

> The PWA install prompt and offline shell only work on the production build (`npm run build && npm run preview`) or over HTTPS.

### Test the PWA

`npm run pwa` builds the app and starts the production preview on **http://localhost:4173** with the mock API (reusing one already running on :4000). Open it in Edge or Chrome → the install icon in the address bar → *Install*. `localhost` counts as secure, so the service worker, install and offline shell all work. Stop with `Ctrl + C`.

Later, for a phone: the preview must be reachable on the Wi-Fi (`preview.host: true` in `vite.config.js`) **and** be a secure origin on the phone — Android Chrome: `chrome://flags` → *Insecure origins treated as secure*, or USB port forwarding from `chrome://inspect`; iPhone: real HTTPS. Windows Firewall must allow Node.js on that network.

## What's inside

- **Paste to play:** the right half of the top box takes one or many links (YouTube, youtu.be, Shorts, embed, live, music, bare ids, `?t=` start times). Nothing playing → the first link plays, the rest queue. Something playing → links join the queue. `Shift+Enter` forces play now. Pasting a link into the search half plays it instead of searching.
- **Queue:** drag to reorder (mouse, touch, keyboard), red delete with **Undo**, **+** opens a small paste box inside the panel, **Autoplay next** and **Loop queue** toggles (loop puts played videos back at the end), shuffle, repeat this video.
- **One player for the whole app:** Settings opens in the right panel. History is a full page in the main area, but the player is only hidden (never unmounted) while it is open, so the video never stops when you look around.
- **Background play** (Settings → Playback → *Keep playing in background*, on by default): the next video starts even when the tab is hidden or the window is minimised. The advance runs straight from the player's "ended" event (no timers, which hidden tabs throttle), and a small safety net presses play once if the browser leaves the new video unstarted, and again when you come back to the tab. Turn it off to get the calm behaviour: the queue waits until the tab is visible and the player is on screen.
- **Recent (panel tab):** the last 20 played videos — play again, add to queue, remove with Undo, and "See full history".
- **History page:** grouped Today / Yesterday / This week / Earlier, search box, Clear all with Undo, play again, add to queue, remove with Undo. A slim "Now playing" bar keeps the hidden player in reach. Kept 30 days.
- **Search:** submit-only (protects the API quota), results in the right panel, Load more, recent searches, calm "resting for today" card when the quota is used up.
- **Resume:** reopening the app cues the last video where you left off.
- **Themes:** Dark (default), Light, Dim, System — from the Calmplay Design System tokens.
- **Focus mode** (`F`), **keyboard shortcuts** (`?` shows the list), toasts that never cover the player, offline banner, update prompt, install button, share target (Android/desktop installed app).

## Keyboard shortcuts

`Space` / `K` play/pause · `↑`/`↓` volume · `M` mute · `←`/`→` 5 s back/forward (Space and the arrows work wherever the focus is — even right after clicking inside the video — except while typing) · `0`–`9` jump to 0–90% · `Shift + →/↑` faster · `Shift + ←/↓` slower · `F` full screen · `N` next · `P` previous · `R` repeat · `S` shuffle · `A` autoplay · `C` copy link · `T` focus mode · `/` search · `L` paste link · `H` history · `,` settings · `]` panel · `Esc` leave full screen / focus / page · `?` help

## Folder map

```
src/
  config/app.js            every number and default (queue size, retention, player host…)
  tokens.css               theme colours generated from the design system (dark, light, dim)
  index.css                Tailwind + component classes (buttons, icon buttons, toasts…)
  components/icons/        the Calmplay soft-duotone icon set
  components/layout/       TopBar, Rail (+ BottomNav on phones), RightPanel
  components/ui/           Thumbnail, VideoRow, Dialog, EmptyState
  features/player/         PlayerProvider (the one YouTube player), stage, now-playing, errors
  features/queue/          queueRepo (IndexedDB), useQueue, QueueView
  features/history/        historyRepo, useHistory, HistoryPage (full page), RecentView (panel tab), HistoryRow
  features/search/         SearchView, recent searches
  features/settings/       settingsRepo (+ useSetting), SettingsView
  features/link-input/     useAddLinks (paste rules)
  features/pwa/            install prompt, update prompt, offline banner
  features/ui/             UiProvider (panel/focus state), shortcuts, theme/retention/share effects
  lib/                     apiClient, apiErrors, queryClient, db, youtubeUrl, format, notify
mock-api/                  dependency-free mock server that follows the API contract
```

## API contract (what the real backend must serve)

Base URL: `VITE_API_BASE_URL` (default `/api/v1`). JSON only. Errors: `{ "error": { "code", "message", "requestId" } }`, and `Retry-After` on 429.

| Endpoint | Response |
|---|---|
| `GET /videos?ids=a,b,c` (≤ 50) | `{ items: Video[], notFound: string[] }` |
| `GET /videos/:id` | `Video` |
| `GET /search?q=&pageToken=&regionCode=&safeSearch=` | `{ items: VideoSummary[], nextPageToken: string \| null }` |
| `GET /videos/:id/suggestions?regionCode=` | `{ groups: [{ id, title, items: VideoSummary[] }] }` |
| `GET /trending?regionCode=` | `{ items: VideoSummary[] }` |
| `GET /health` | `{ ok: true }` |

`VideoSummary = { id, title, channelId, channelTitle, thumbnailUrl, durationSec, publishedAt, liveStatus: 'none'|'live'|'upcoming', embeddable, madeForKids }`
`Video = VideoSummary + { description, categoryId, tags, viewCount, likeCount }`

Error codes the UI understands: `VALIDATION_ERROR`, `VIDEO_NOT_FOUND`, `RATE_LIMITED`, `SEARCH_QUOTA_EXHAUSTED`, `QUOTA_EXHAUSTED`, `UPSTREAM_ERROR`, `UPSTREAM_TIMEOUT`.

### Mock API test inputs

The mock fetches real titles from YouTube's public oEmbed (no key) when online. Special inputs: id `AAAAAAAAAAA` not found · `BBBBBBBBBBB` not embeddable · `LLLLLLLLLLL` live · `UUUUUUUUUUU` upcoming · search `__quota` · `__empty` · `__error` · `__slow`.

## Deploying

Serve `dist/` over HTTPS with:
- SPA rewrite: every non-file path → `/index.html`
- `Referrer-Policy: strict-origin-when-cross-origin` (without a referrer the player shows error 153)
- `Cache-Control: no-cache` for `index.html` and `sw.js`; long cache for `/assets/*`
- Point `VITE_API_BASE_URL` at the real backend before `npm run build`.
