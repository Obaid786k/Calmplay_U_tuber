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
| `npm test` | Unit and app tests (link parsing, formatting, queue/history/playlists/notes storage, stats, 30-day cleanup, the app flows) |

> The PWA install prompt and offline shell only work on the production build (`npm run build && npm run preview`) or over HTTPS.

### Test the PWA

`npm run pwa` builds the app and starts the production preview on **http://localhost:4173** with the mock API (reusing one already running on :4000). Open it in Edge or Chrome → the install icon in the address bar → *Install*. `localhost` counts as secure, so the service worker, install and offline shell all work. Stop with `Ctrl + C`.

Later, for a phone: the preview must be reachable on the Wi-Fi (`preview.host: true` in `vite.config.js`) **and** be a secure origin on the phone — Android Chrome: `chrome://flags` → *Insecure origins treated as secure*, or USB port forwarding from `chrome://inspect`; iPhone: real HTTPS. Windows Firewall must allow Node.js on that network.

## What's inside

- **Similar videos** (under the player): recommendations for the video that's playing, from your own history and playlists, the most similar on top — they change with every video. What counts, and is shown on the card: words shared by the titles (*Similar: Arijit Singh* — several words count for much more than one, a word most of your videos have for little), the same channel (*More from …*), a playlist both are in (*Also in Evening*), and often watched on the same days (*Often watched with this*). Your usual mix follows them, and takes over (*Mix for you*) when nothing is like the video. It compares words, not meanings; no API call, nothing leaves the device (`features/mix/similar.js`). Suggestions (this list and *Mix for you*) look at the **latest 10,000 videos** of your history (`MIX_HISTORY_MAX`), plus everything in your playlists; nothing is deleted, older videos stay in History. So a long history doesn't slow them: measured with a made-up history of 100,000 videos (production build), Home is there in ~0.3 s, and on a slow phone (CPU slowed 4×) the first video's list comes after ~2.4 s without a freeze longer than ~0.4 s. The History page, Stats and Settings still read all of it.
- **Mix for you** (Home, and below the similar ones under the player; made on this device): from your own history and playlists — no API call, nothing leaves the device (`features/mix`). Signals, each shown on the card: *More from <the channel you're watching>*, *You've played it 6×*, *Haven't played in a while*, *In <playlist> · not played yet*; what you just played (last 6 h), what's queued and what can't play are left out; at most 3 per channel; *New mix* reshuffles. Under the player the list is folded into a slim bar by default — **scroll / swipe down** past the player (or click it) and it opens; *Play mix* plays the first and queues the rest. **Endless:** 12 cards at a time — scroll near the end and the next 12 take the place of the placeholder cards, until your history and playlists run out (*That's everything… · New mix*). Thumbnails everywhere load lazily and fade in. Also on **Home**, as the last, endless shelf. **No suggestions yet** (a fresh install, or too little history): a calm note says how the mix fills up — never an empty shelf. Settings → Playback → *Keep "Mix for you" open*. (YouTube-API suggestions — *Popular right now*, `/trending` — stay off: `FEATURES.suggestions = false`.)
- **Chapters** (`O`, the chapters button under the video, or the chapter chip next to *Ends at*): read from the timestamps in the video's description, with YouTube's rules (starts at 0:00, at least 3, going up, ≥ 10 s each), so they match the marks on YouTube's own bar. They open on top of the side panel; the queue / recent folds into one bar below (*Queue · 12 — Next: …*) — click it for half and half, the chevron folds it again. The playing chapter is marked and fills up; click one to jump; **Sync** keeps it in view as the video moves on. In cinema mode the chapter name shows next to the time and the seek line has chapter breaks. Descriptions are fetched from `/videos` for videos played from the queue / history (memory cache only).
- **Notes** (`Shift + N`, or the notes button under the video): opens on top of the side panel like Chapters (the queue folds into a bar below). Each note is pinned to a moment — the time is taken when you start writing (click it to take the current time again) — with an optional **topic** (your earlier topics are suggested) and your text; `Ctrl + Enter` saves. Notes are listed in video order with the one you're at marked; click a time to jump there, edit in place, delete with Undo. **Library → Notes** has every note grouped by video, with search and *Export* (a Markdown file with a link to each moment). Stored in IndexedDB (`notes`), backed up, and the video titles in them are refreshed like History's.
- **Stats** (`G`, rail / bottom bar): watch time per day (per week over 90 days), with a tooltip on every bar and a table view; totals for 7 / 30 / 90 days with the change vs the period before, videos and plays, daily average, streak (days in a row with a minute or more), top channels and your most played videos. Only time a video is actually *playing* counts, written every 15 s to a `watch` table — one row per day and video with just the ids and the seconds, so nothing in it expires; titles come from your history. Off with *Count watch time* (and while history is off); *Clear stats* in Settings → History & privacy. Chart colour: `--viz-1` per theme in `tokens.css`, checked with a palette validator against each theme's surface.
- **App feel on phones and tablets** (Material 3 / Apple HIG): a 64px top bar with one field — *Search or paste a link* — and a **Paste** button that plays a copied YouTube link in one tap; a Material **navigation bar** (pill behind the selected icon, Queue count badge) and, on touch tablets, an 80px **rail** with the same pill; the **mini player docks above the bottom bar** like the YouTube / Spotify apps (video, title, channel, play/pause, close, a thin progress line — tap or swipe up = big player, swipe down = close); notifications are **snackbars** on phones (one at a time, full width above the bar, 3–6 s, swipe to dismiss); the bottom sheet has 28px corners, a 32×4 handle and a 32 % scrim; touch controls are at least 40px with a 44px finger area (the queue's drag handles are 36px wide, to leave room for the title), show a pressed state layer and never stay "hovered". On phones, **dialogs** (Save to playlist, confirmations, shortcuts) and the **sleep-timer menu** are bottom sheets (rise from the bottom, pull the handle down / Esc / Back to close, actions as full-width buttons); Library / Stats / Settings have app-style titles and no back arrow (the bottom bar is the way home). Desktop with a mouse is unchanged.
- **Under the video on phones and tablets** (below 1024px): title · one line of details (channel, quality, when it ends) · **every button in one card**, equal cells with a label under each icon and nothing hidden off the side — *Repeat · Previous · Play · Next · Sleep*, then *Save · Captions · Notes · Chapters (or Copy link) · More* (two rows on a phone, one on a tablet; *More* has Mini player, Copy link and Open on YouTube) · an **Up next** card with the next video and how many wait, and **Recent** beside it: one tap opens the queue or Recent as a sheet. Desktop keeps its compact toolbar.
- **Back** (the phone's button or gesture, the browser's arrow) goes to the screen you came from — it closes the queue sheet or cinema mode first — and leaves the app only from Home (`ui/backStack.js`). A new page opens at its top; going back returns to where you had scrolled (`ui/usePageScroll.js`).
- **YouTube's own buttons** (⚙ quality / speed, CC) work the same in every view — normal, mini, cinema, full screen — with a mouse and with a finger. The app lets go of a resting mouse so YouTube's bar hides sooner, and catches swipes on the video; it does neither over that row of buttons, nor for 20 s after a click that may have opened the ⚙ menu (`player/videoClicks.js`).
- **Phones:** the player follows your finger, like YouTube's. The **grip under the big video** (the video itself takes YouTube's own touches): pull it **down** and the player shrinks into the mini player over the last page you had open (Library at first); swipe it **up** for **full screen** (turns to landscape on Android; iPhone has no full screen for pages — use the video's own button). **On the video itself** (touch screens), like the YouTube app: swipe **up** for full screen, swipe **down** in full screen to leave it — this works once YouTube's own controls have hidden (≈3 s after your last touch on the video while it plays); a tap there only wakes the video, the next tap shows YouTube's controls (cinema mode too). In full screen, the small **handle in the middle of the top edge** pulled down leaves it too. The mini player: **tap** it, or pull it **up** and it grows into the big player; pull it **down** to close it; a sideways drag still moves it. Let go early and it glides back. The side panel (queue, recent, search results, chapters, notes) is a **bottom sheet** on phones and tablets: *Queue* in the bottom bar (tablets: in the rail) or the *Up next* card opens it; pull it down anywhere (a list once it's scrolled to the top), tap outside, `Esc` or Back closes it; the page behind it stays still while it's open. In the top bar, the field you type in takes the whole row. A phone on its side counts as a phone: the whole video fits under the top bar, the mini player stays under half the screen's height and has the same gestures.
- **Paste to play:** the right half of the top box takes one or many links (YouTube, youtu.be, Shorts, embed, live, music, bare ids, `?t=` start times). Nothing playing (also when the last video only waits after reopening the app, or has finished) → the first link plays, the rest queue. Something playing or paused → links join the queue. `Shift+Enter` forces play now. Pasting a link into the search half plays it instead of searching.
- **Playlists:** paste a `youtube.com/playlist?list=…` link and its videos join the queue (as many as fit — the queue holds 50; YouTube hands an embedded player up to ~200). No backend or API key needed: a hidden, muted YouTube player reads the list and is removed again. Private lists, *Watch later* and *Liked videos* can't be read.
- **The playing video is always the top row** of the queue, the rest below it in the order they'll play: a video played from the middle comes up, and the rows that were above it go to the end (where *Next* would have reached them anyway — the play order doesn't change). With *Loop queue* the one that just played goes to the bottom.
- **Play next (default) — the top of the queue:** anything you add, from anywhere (a pasted link, the **+** on Recent / History / search / Mix for you / Home, a playlist) goes to the **top**: right under the playing video, or at the very top when nothing from the queue is playing. The newest add plays next; a batch keeps its own order; a video that's already queued moves up instead of being doubled. The queue scrolls to show it and it glows for a moment. Settings → Playback → *Adding to the queue* switches to *Add to end*.
- **Paste or drop a link anywhere:** `Ctrl/Cmd + V` anywhere outside a text box, or drag a link (from the address bar, another tab, a chat) and drop it on the app. It plays when nothing is on, otherwise it joins the queue (as above).
- **Ends at:** under the video, a small pill shows when it will finish ("Ends at 9:42 PM · 12:05 left") — at the current speed (1.5× ends sooner), after seeks, and moving on with the clock while paused. Not for live streams.
- **Full-screen progress line:** in full screen (`F`) a 2 px hairline along the bottom edge shows how far the video is; it never catches the mouse.
- **Backup & restore** (Settings → Backup & restore): download one JSON file with your history, queue, settings, playlists, notes and watch time (every table). Restore it here or in another browser: *Merge* keeps what's here and adds what's new (no repeats in the queue or notes, latest play wins in history, the larger count wins in stats), *Replace everything* clears this device first.
- **Queue:** drag to reorder (mouse, touch, keyboard), red delete with **Undo**, **+** opens a small paste box inside the panel, **Loop queue** toggle, **Shuffle** with **Undo**, repeat this video. *Next* always follows the order on screen — also after a shuffle or drag while a video plays. Autoplay next lives in Settings → Playback (and `A`).
- **Home — where the app opens** (like YouTube's): no empty player box, just things to watch — *Jump back in* (your history), *Up next in your queue*, *Your playlists*, then **Mix for you**, endless as you scroll. A first visit shows a welcome card (*Search or paste a link*). **The player opens when you play something** — a card, the queue, Recent, search, a link; a video already on keeps playing in the mini player while you're on Home (tap it to open the player). The Home button / logo always brings you back here; when everything is reset the app returns to Home. After a reload the last video waits, ready where you left off, in the mini player over Home.
- **One player for the whole app:** Home, Library, Stats and Settings are full pages; while one is open the video keeps playing in a floating, draggable mini player (the iframe is never moved or reloaded).
- **Background play** (Settings → Playback → *Keep playing in background*, on by default): the next video starts even when the tab is hidden or the window is minimised. The advance runs straight from the player's "ended" event (no timers, which hidden tabs throttle), and a small safety net presses play once if the browser leaves the new video unstarted, and again when you come back to the tab. Turn it off to get the calm behaviour: the queue waits until the tab is visible and the player is on screen.
- **Recent (panel tab):** the last 20 played videos — play again, add to queue, remove with Undo, and "See full history".
- **Library** (`H`, rail / bottom bar): one page with three tabs — **History** (grouped Today / Yesterday / This week / Earlier, search, stats, Clear all with Undo, play again, add to queue, save to playlist, remove with Undo) **Playlists** and **Notes**. A slim mini player keeps the video in reach. Kept until you delete it.
- **Playlists (your own):** like YouTube's — a **Save** button under the video (`Shift + S`, also on History, search, Home and queue rows) opens *Save to…*: every playlist with a tick when the video is in it (click to add / take it out right away) and *New playlist*. The Playlists tab shows them as cards; a playlist page has *Play all*, *Shuffle*, *Add to queue*, rename, delete (with Undo), drag to reorder, remove videos, and "play from here" on any video. *Play all* plays the first video and puts the rest right after it in the queue (the queue holds 50). Save the whole queue as a playlist from the queue header. Up to 200 playlists × 500 videos, stored in IndexedDB (`playlists`, `playlistItems`); their YouTube details are refreshed like History's.
- **Multi-select** in the queue, History and a playlist: the select button (☑) in the list header, then click rows (Shift + click for a range, `Ctrl/Cmd + A` for all, `Esc` or *Done* to leave). Actions on the selection: play, add to queue, save to playlist, remove — removing has Undo.
- **Mini player + Home** (`I`, or the mini-player button under the video): the video shrinks to the floating mini player and *Home* takes the whole space. `I` again (or the mini player's expand button / a tap on it, `Esc`) brings the big player back. With nothing loaded, `I`, `Esc` and `T` never open an empty player. Page *Back* buttons return to Home or the player — wherever you came from.
- **Search:** submit-only (protects the API quota), results in the right panel, Load more, recent searches, calm "resting for today" card when the quota is used up.
- **Updates (installed app and the live site):** after a new deploy the app finds the new version by itself (on start, every 30 minutes, and when you come back to it). A small dot then sits on **Settings** (rail and phone bar), on the *App* section chip and on the *Updates* row, and the top of Settings shows an *Update available* card with **Update**. Update reloads once (with *Continue playing on reload* the video carries on); the dot and the card go away once the app has updated. Settings → App → Updates: *Check for updates* always answers (up to date / update ready / couldn't check) and becomes *Update now* when one is waiting. It never reloads by itself.
- **Pull to refresh:** off. Installed app only: pulling the page down from the top never reloads the app; Settings → App → *Pull down to refresh* turns it back on. In a browser tab the browser decides.
- **Reload confirm:** off. Installed app only: Settings → App → *Ask before reloading* turns on the browser's "Reload?" box while a video is on (never for updates, never while the app is hidden).
- **Video quality and data:** only YouTube can set the quality (the video's own ⚙ → Quality; its API, the `vq` parameter and a smaller player change nothing). Measured on the same video: 720p ≈ 133 KB per second of video, 144p ≈ 22 KB (mostly sound) — the app itself adds nothing on top. YouTube remembers your choice inside its iframe; browsers that don't keep that (Safari, private tabs, clear on exit) go back to Auto on the next visit. So the badge under the player shows what's really streaming (*144p*), and when a video starts at 480p or more after you watched in 360p or less, Calmplay says so once (`player/streamQuality.js`).
- **No connection:** pressing play offline says so after a few seconds, with *Try again*; when the connection is back the player is rebuilt and carries on by itself.
- **Resume:** reopening the app keeps the last video ready where you left off, in the mini player — press play to carry on; until then no video data is used. Settings → Playback → *Continue playing on reload* (off by default) makes it play by itself, except with the phone's Data Saver on. Saved in `localStorage` (`calmplay-resume`).
- **Captions** (`C`, the CC button, or Settings → Playback): on for every video that has them, in your language when there is one. Video *quality* can't be set from an app any more — YouTube ignores it for embedded players and picks it from the player size and network (full screen `F` usually gets the best).
- **Sleep timer** (moon button next to Repeat): pause after 15 / 30 / 45 / 60 minutes, or at the end of this video. The button shows the time left.
- **Lock screen & media keys** (Media Session): title, channel and thumbnail on the phone's lock screen / notification and the browser's media hub; play / pause, previous / next and ±10 s from there, and from the keyboard's media keys. **Bluetooth earbuds (TWS) and headphones** use the same: tap = play / pause, double = next, triple = previous — also with Calmplay in another tab or app. A press counts like a tap on the app (sound back on if it was playing muted); play while the queue waits moves on. While a video loads or plays, an inaudible tone (20 Hz, -80 dB, Web Audio) keeps the Bluetooth link awake so the start of a video isn't swallowed (not on iPhone / iPad; `player/audioKeepAlive.js`).
- **Themes:** Dark (default), Light, Dim, Aurora (calm paper canvas), Paper (soft dot grid).
- **Cinema mode** (`T`, the film button in the top bar, or Settings → Cinema mode): the app becomes a dark theatre. **Ambient glow** like YouTube's ambient mode / a TV's bias light: light spills from the edges of the screen (measured to the player, so it follows it) plus a faint wash on the room, in the film's colours — made from YouTube's three stills of the video (≈25 / 50 / 75 %), no screen sharing. `glowEngine.js` reads each still into a 12 × 6 colour grid (OKLab, colourful pixels count more), glides between them (Catmull-Rom) as the video plays, follows seeks quickly, breathes a little while playing and paints a tiny canvas that CSS stretches and blurs. Playing .85 · paused .5 · finished off; brighter pictures glow a little stronger. Phones: 30 fps and a smaller spill; low-end devices: 24 fps and no breathing; Save-Data: no glow. Fallbacks: stills not readable → they cross-fade instead; no stills or a live stream → no glow. Tuning: `CINEMA.glow` in `config/app.js` and `--spill-x`, `--spill-y`, `--blur`. **Film look** on the picture (also in full screen): a cinema colour grade, teal-and-amber tone, vignette and grain; optional **letterbox bars**. The screen is nearly full screen (same small space above and below, a little room left and right for the light, softly rounded corners); a top row in the room, never on the picture: the app's logo in the top-left corner and ✕ (or `T` / `Esc`) in the top-right corner. No title and no control bar of our own: YouTube's player controls and the keyboard do that. While it plays the logo, ✕ and cursor fade when the mouse rests; **paused, nothing hides** and the glow dims. Settings → Cinema mode: ambient light Off / Soft / Bright, film grain, hide the cursor after 1.5 / 2.5 / 5 s, film look, letterbox bars. Tuning: the `--cine-*` and `--film-*` variables in `index.css`. `T` or `Esc` leaves; `F` is still true full screen. ⚠ The film look and the letterbox bars probably break YouTube's API policies — see *Policy to-do* below.
- **Keyboard shortcuts** (`?` shows the list; on the History and Settings pages ↑ ↓ scroll, and Space presses a control you reached with Tab), toasts that never cover the player, offline banner, update prompt, install button, share target (Android/desktop installed app).

## Data on this device

Everything is stored in the browser — no account, no server copy:

| What | Where | How long |
|---|---|---|
| Queue (max 50) | IndexedDB (`queue`) | until you remove it |
| History (one row per video, play count) | IndexedDB (`history`) | until you delete it |
| Settings | IndexedDB (`settings`) | until *Delete all data* |
| Your playlists | IndexedDB (`playlists`, `playlistItems`) | until you delete them |
| Your notes (moment, topic, text) | IndexedDB (`notes`) | until you delete them |
| Watch time for Stats (day, video id, channel id, seconds) | IndexedDB (`watch`) | until *Clear stats* |
| Recent searches | IndexedDB (`searches`) | 30 days |
| Backup file (only when you make one) | your Downloads folder | yours to keep |
| Continue-where-you-left-off, mini player position, theme, last video quality | `localStorage` | until *Delete all data* |
| App files (offline shell) | Cache Storage (service worker) | until the next app version |

- The app asks the browser to **protect** this storage (`navigator.storage.persist()`), so it isn't cleared when the disk runs low. Settings → History & privacy shows the size and whether it's protected (installed apps are usually protected straight away).
- **YouTube details expire, your data doesn't.** YouTube's developer policy allows keeping titles, channel names and thumbnails for 30 days unless refreshed, so rows older than 25 days get fresh details from `/videos` a few times a day (`lib/freshness.js`). A video removed from YouTube stays in your list as "YouTube video" (not playable). If refreshing isn't possible for 30 days (offline), the row stays but shows "YouTube video" until it can be refreshed.
- Videos themselves are **never stored**: they stream from YouTube inside its player, so playing needs a connection (see YouTube's policy on offline playback).

## Keyboard shortcuts

`Space` / `K` play/pause · `↑`/`↓` volume · `M` mute · `←`/`→` 5 s back/forward (Space and the arrows work wherever the focus is — even right after clicking inside the video — except while typing) · `0`–`9` jump to 0–90% · `Shift + →/↑` faster · `Shift + ←/↓` slower · `F` full screen · `N` next · `Shift + N` notes · `P` previous · `R` repeat · `S` shuffle · `A` autoplay · `C` captions on/off (remembered for every video) · `Shift + C` copy link · `T` cinema mode · `/` search · `L` paste link · `Ctrl/Cmd + V` (outside a text box) add a link · `H` library · `G` stats · `I` mini player + Home · `O` chapters · `Shift + S` save to playlist · `,` settings · `]` panel · `Esc` leave full screen / cinema / page · `?` help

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
| `GET /videos/:id/suggestions?regionCode=` | `{ groups: [{ id, title, items: VideoSummary[] }] }` — planned, the app doesn't call it yet |
| `GET /trending?regionCode=` | `{ items: VideoSummary[] }` — not called while suggestions are off (`FEATURES.suggestions` in `src/config/app.js`) |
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

## ⚠ Policy to-do (before a public release)

Some cinema features were built on purpose even though they probably break YouTube's API policies (no overlays on / changes to the embedded player). Each is behind a setting, listed in `POLICY_REVIEW` in `src/config/app.js`, and marked with a warning in Settings → Cinema mode:

| Feature | What it does | Setting |
| --- | --- | --- |
| Film look | colour grade (CSS filter) on the player; tone, vignette and grain drawn over it | `cinemaFilmLook` (on) |
| Letterbox bars | black bars drawn over the top and bottom of the picture | `cinemaLetterbox` (off) |
| Full-screen progress line | a hairline over the bottom of the picture in full screen | always on |

`POLICY_SAFE = true` in `src/config/app.js` switches the first three off at once and hides their settings.

