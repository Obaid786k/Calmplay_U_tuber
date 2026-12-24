import { useEffect, useRef, useState } from 'react';
import { useSettings, settingsRepo } from '@/features/settings/settingsRepo';
import { useHistory } from '@/features/history/useHistory';
import { useQueue } from '@/features/queue/useQueue';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useUi } from '@/features/ui/UiProvider';
import { db, deleteAllData, protectStorage, storageInfo } from '@/lib/db';
import { downloadBackup, readBackupFile, restoreBackup, summarize } from '@/lib/backup';
import { notify } from '@/lib/notify';
import { useLiveQuery } from 'dexie-react-hooks';
import { APP_VERSION, REGIONS, MAX_QUEUE, CINEMA, POLICY_SAFE } from '@/config/app';
import Dialog from '@/components/ui/Dialog';
import InstallButton from '@/features/pwa/InstallButton';
import { useInstallState, isStandalone } from '@/features/pwa/installPrompt';
import { checkForUpdate, applyUpdate, useUpdateState } from '@/features/pwa/updateStore';
import UpdateDot from '@/features/pwa/UpdateDot';
import UpdateCard from '@/features/pwa/UpdateCard';
import {
  BackIcon, KeyboardIcon, UserIcon, SunIcon, AutoplayIcon, SearchIcon, HistoryIcon, InfoIcon, CheckIcon, DeleteIcon, AlertIcon,
  ArchiveIcon, DownloadIcon, UploadIcon, FilmIcon,
} from '@/components/icons';

const SECTIONS = [
  { id: 'profile', label: 'Profile', Icon: UserIcon },
  { id: 'appearance', label: 'Appearance', Icon: SunIcon },
  { id: 'cinema', label: 'Cinema mode', Icon: FilmIcon },
  { id: 'playback', label: 'Playback', Icon: AutoplayIcon },
  { id: 'links', label: 'Links & search', Icon: SearchIcon },
  { id: 'privacy', label: 'History & privacy', Icon: HistoryIcon },
  { id: 'backup', label: 'Backup & restore', Icon: ArchiveIcon },
  { id: 'app', label: 'App', Icon: InfoIcon },
];

const THEMES = [
  ['dark', 'Dark', 'Easy on the eyes at night'],
  ['light', 'Light', 'Bright and clear'],
  ['dim', 'Dim', 'A softer dark'],
  ['aurora', 'Aurora', 'Calm paper canvas'],
  ['paper', 'Paper', 'Soft white with dots'],
  ['system', 'System', 'Follows your device'],
];

/**
 * Settings as a full page (like History; the video keeps playing in the mini player).
 * Standard layout: a section menu (left when there's room, a sticky chip bar on top otherwise)
 * that follows your scroll, and grouped cards — every row is "what it does" on the left and
 * the control on the right. Everything saves as soon as you change it.
 */
export default function SettingsPage() {
  const { settings: s } = useSettings();
  const set = (k) => (v) => settingsRepo.set(k, v);
  const { clear: clearHistory, rows: historyRows } = useHistory();
  const { clear: clearQueue, rows: queueRows } = useQueue();
  const { reset, quality } = usePlayer();
  const { closePage, setShortcutsOpen, toggleFocus } = useUi();
  const installState = useInstallState();
  const [confirm, setConfirm] = useState(false);
  const [active, setActive] = useSectionSpy();

  const watchRows = useLiveQuery(() => db.watch.count(), [], 0);
  async function clearStats() {
    const rows = await db.watch.toArray();
    await db.watch.clear();
    notify.info('Stats cleared', { id: 'stats-cleared', action: { label: 'Undo', onClick: () => db.watch.bulkPut(rows) } });
  }

  async function wipe() {
    setConfirm(false);
    reset();
    await deleteAllData();
    notify.success('Your data on this device was deleted', { id: 'wiped' });
  }

  function goTo(id) {
    const el = document.getElementById(`settings-${id}`);
    if (!el) return;
    const reduce = document.documentElement.dataset.motion === 'reduce' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    setActive(id, true);
  }

  return (
    <section aria-labelledby="settings-title" className="page-in mx-auto flex w-full max-w-275 flex-col gap-5">
      <header className="page-head flex items-center gap-3">
        <button type="button" className="page-back ib ib-ghost" onClick={closePage} aria-label="Back" title="Back  Esc">
          <BackIcon size={18} />
        </button>
        <div className="min-w-0">
          <h1 id="settings-title" className="m-0 text-xl font-bold leading-tight tracking-[-0.01em] @xl/stage:text-2xl">Settings</h1>
          <p className="m-0 text-[13px] text-ink-muted">Changes save automatically</p>
        </div>
      </header>

      <UpdateCard />

      <div className="grid gap-6 @4xl/stage:grid-cols-[200px_minmax(0,1fr)] @4xl/stage:gap-10">
        {/* Section menu: chips on top (narrow), a sticky list on the left (wide). */}
        <nav
          aria-label="Settings sections"
          className="sticky top-0 z-10 -mx-3 flex gap-1 overflow-x-auto bg-bg/95 px-3 py-1.5 backdrop-blur-sm @4xl/stage:mx-0 @4xl/stage:flex-col @4xl/stage:self-start @4xl/stage:overflow-visible @4xl/stage:bg-transparent @4xl/stage:px-0 @4xl/stage:py-0 @4xl/stage:backdrop-blur-none"
        >
          {SECTIONS.map(({ id, label, Icon }) => (
            <a
              key={id}
              href={`#settings-${id}`}
              className="nav-item"
              aria-current={active === id ? 'true' : undefined}
              onClick={(e) => { e.preventDefault(); goTo(id); }}
            >
              <Icon size={17} />{label}{id === 'app' ? <UpdateDot inline /> : null}
            </a>
          ))}
        </nav>

        <div className="flex min-w-0 max-w-195 flex-col gap-9">
          <Section id="profile" Icon={UserIcon} title="Profile" description="How you appear in Calmplay.">
            <Card>
              <Row title="Display name" description="Shown on your avatar in the sidebar." htmlFor="settings-name">
                <NameField id="settings-name" value={s.displayName} />
              </Row>
            </Card>
          </Section>

          <Section id="appearance" Icon={SunIcon} title="Appearance" description="Theme and motion. Pick what's easiest on your eyes.">
            <div role="radiogroup" aria-label="Theme" className="grid grid-cols-2 gap-3 @2xl/stage:grid-cols-3">
              {THEMES.map(([id, label, hint]) => (
                <button key={id} type="button" role="radio" aria-checked={s.theme === id} className="theme-card" onClick={() => set('theme')(id)}>
                  <ThemePreview id={id} />
                  <span className="flex items-center justify-between gap-2 px-3 py-2.5">
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold text-ink">{label}</span>
                      <span className="block truncate text-[11px] text-ink-muted">{hint}</span>
                    </span>
                    <span className="theme-check" aria-hidden="true"><CheckIcon size={12} strokeWidth={3} /></span>
                  </span>
                </button>
              ))}
            </div>
            <Card>
              <ToggleRow
                title="Reduce motion"
                description="Turns off animations. When off, Calmplay follows your device's setting."
                checked={s.reduceMotion === 'on'}
                onChange={(v) => set('reduceMotion')(v ? 'on' : 'system')}
              />
            </Card>
          </Section>

          <Section id="cinema" Icon={FilmIcon} title="Cinema mode" description="A dark theatre around the video (T): the room goes dark and the screen lights it up in the film's colours.">
            <Card>
              <Row
                title="Ambient light"
                description={{
                  off: 'Off: just the dark room.',
                  soft: 'Soft: a gentle light around the screen, in the film\u2019s colours.',
                  bright: 'Bright: the screen glows into the room in the film\u2019s colours, changing smoothly as it plays (from YouTube\u2019s pictures of the video — no screen sharing).',
                }[s.cinemaAmbient] ?? ''}
              >
                <div className="seg w-56 grid-cols-3" role="radiogroup" aria-label="Ambient light">
                  {[['off', 'Off'], ['soft', 'Soft'], ['bright', 'Bright']].map(([id, label]) => (
                    <button key={id} type="button" role="radio" aria-checked={s.cinemaAmbient === id} onClick={() => set('cinemaAmbient')(id)}>{label}</button>
                  ))}
                </div>
              </Row>
              <ToggleRow title="Film grain" description="A faint, moving grain on the dark room (and on the picture with the film look)." checked={s.cinemaGrain} onChange={set('cinemaGrain')} />
              <Row title="Hide the cursor after" description="While the video plays and the mouse rests, the cursor and the logo fade. Paused, they stay.">
                <div className="seg w-56 grid-cols-3" role="radiogroup" aria-label="Hide the cursor after">
                  {CINEMA.hideAfterChoices.map((ms) => (
                    <button key={ms} type="button" role="radio" aria-checked={s.cinemaHideAfter === ms} onClick={() => set('cinemaHideAfter')(ms)}>{ms / 1000} s</button>
                  ))}
                </div>
              </Row>
              {!POLICY_SAFE ? (
                <>
                  <div className="flex items-start gap-2.5 border-t border-line bg-warning-soft/40 px-4 py-3 text-xs leading-relaxed text-ink-2" role="note">
                    <span className="mt-0.5 shrink-0 text-warning"><AlertIcon size={16} /></span>
                    <span><b className="text-ink">Experimental — may break YouTube&rsquo;s policy.</b> The two options below draw on the YouTube player, which YouTube&rsquo;s API policies don&rsquo;t allow. Fine on your own device for now; to be reviewed before Calmplay is published.</span>
                  </div>
                  <ToggleRow title="Film look on the picture" description="Cinema colour (a little more contrast and colour, a teal-and-amber tone), a soft vignette and the grain on the video itself — also in full screen." checked={s.cinemaFilmLook} onChange={set('cinemaFilmLook')} />
                  <ToggleRow title="Letterbox bars" description="Black bars over the top and bottom of the picture for a wide-screen feel. They cover a little of the picture (and YouTube's own controls)." checked={s.cinemaLetterbox} onChange={set('cinemaLetterbox')} />
                </>
              ) : null}
              <Row title="Try it" description="Opens the player in cinema mode. Leave with T or Esc.">
                <button type="button" className="btn" onClick={toggleFocus}><FilmIcon size={16} />Open cinema mode</button>
              </Row>
            </Card>
          </Section>

          <Section id="playback" Icon={AutoplayIcon} title="Playback" description="What happens when a video ends, and around the player.">
            <Card>
              <Row title="Adding to the queue" description={s.queueAddMode === 'end' ? 'Videos you add wait at the end of the queue.' : 'The playing video is always on top; videos you add go right under it, the rest move down — the newest plays next. From anywhere: search, suggestions, History, links, playlists.'}>
                <div className="seg w-56 grid-cols-2" role="radiogroup" aria-label="Adding to the queue">
                  {[['next', 'Play next'], ['end', 'Add to end']].map(([id, label]) => (
                    <button key={id} type="button" role="radio" aria-checked={s.queueAddMode === id} aria-pressed={s.queueAddMode === id} onClick={() => set('queueAddMode')(id)}>{label}</button>
                  ))}
                </div>
              </Row>
              <ToggleRow title="Continue playing on reload" description={s.resumeOnStart ? 'When you reopen Calmplay, the last video plays by itself from where you left off. Uses data as soon as the app opens (not with your phone\'s Data Saver on).' : 'When you reopen Calmplay, the last video waits where you left off. No video data is used until you press play.'} checked={s.resumeOnStart} onChange={set('resumeOnStart')} />
              <Row title="Video quality" description="Only YouTube can change it: tap ⚙ on the video → Quality. 144p–360p use far less data than 720p, and YouTube keeps your choice for the next videos. If it ever forgets it, Calmplay tells you.">
                <span className="badge badge-count">{quality ? `Now ${quality}p` : 'Nothing playing'}</span>
              </Row>
              <ToggleRow title="Autoplay next video" description="Starts the next video in your queue when one ends." checked={s.autoplayNext} onChange={set('autoplayNext')} />
              <ToggleRow title="Keep playing in background" description="The next video starts even when this tab isn't open." checked={s.backgroundPlay} onChange={set('backgroundPlay')} />
              <ToggleRow title="Loop queue" description="Videos stay in the queue and it starts over after the last one." checked={s.loopQueue} onChange={set('loopQueue')} />
              <ToggleRow title="Captions" description="Show captions on every video that has them (in your language when there is one). Shortcut: C." checked={s.captions} onChange={set('captions')} />
              <ToggleRow title="Repeat this video" description="Plays the current video again and again." checked={s.repeatOne} onChange={set('repeatOne')} />
              <ToggleRow title={'Keep "Similar videos" open'} description="Under the player: videos from your history and playlists, the ones most like the video that's playing first (made on this device). Off: a slim bar — scroll down or click it to open — and the player gets more room." checked={s.showSuggestions} onChange={set('showSuggestions')} />
              <ToggleRow title="Chapters follow the video" description="In the Chapters panel (O), the playing chapter stays in view (Sync)." checked={s.chaptersSync} onChange={set('chaptersSync')} />
            </Card>
          </Section>

          <Section id="links" Icon={SearchIcon} title="Links & search" description="Pasting links and searching YouTube.">
            <Card>
              <ToggleRow
                title="Play pasted links right away"
                description="Paste a link in the top bar and it plays — or joins the queue while something is playing."
                checked={s.autoSubmitPaste}
                onChange={set('autoSubmitPaste')}
              />
              <Row title="Region" description="Used for search results and what's popular." htmlFor="settings-region">
                <select
                  id="settings-region"
                  value={s.regionCode}
                  onChange={(e) => set('regionCode')(e.target.value)}
                  className="h-9 min-w-48 rounded-lg border border-line-strong bg-bg px-2.5 text-[13px] text-ink outline-none transition-colors focus:border-primary-2"
                >
                  {REGIONS.some(([c]) => c === s.regionCode) ? null : <option value={s.regionCode}>{s.regionCode}</option>}
                  {REGIONS.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                </select>
              </Row>
              <Row title="Safe search" description="How strictly search filters mature results.">
                <div className="seg w-56 grid-cols-2" role="radiogroup" aria-label="Safe search">
                  {[['moderate', 'Moderate'], ['strict', 'Strict']].map(([id, label]) => (
                    <button key={id} type="button" role="radio" aria-checked={s.safeSearch === id} aria-pressed={s.safeSearch === id} onClick={() => set('safeSearch')(id)}>{label}</button>
                  ))}
                </div>
              </Row>
            </Card>
          </Section>

          <Section id="privacy" Icon={HistoryIcon} title="History & privacy" description="Everything stays on this device. Your history, queue, playlists, notes and stats are kept until you delete them.">
            <Card>
              <StorageRow />
              <ToggleRow title="Save watch history" description="Videos you play show up in Library → History and Recent." checked={s.historyEnabled} onChange={set('historyEnabled')} />
              <ToggleRow title="Count watch time" description={s.historyEnabled ? 'For Stats (G): how long videos play each day. Only video and channel ids and the time are kept.' : 'For Stats (G). Off while watch history is off.'} checked={s.statsEnabled && s.historyEnabled} onChange={set('statsEnabled')} disabled={!s.historyEnabled} />
              <Row
                title="Clear watch history"
                description={historyRows.length ? `Removes the ${historyRows.length} video${historyRows.length === 1 ? '' : 's'} in your history. You can undo right after.` : 'Your history is empty.'}
              >
                <button type="button" className="btn" onClick={clearHistory} disabled={!historyRows.length}>Clear history</button>
              </Row>
              <Row
                title="Clear queue"
                description={queueRows.length ? `Removes the ${queueRows.length} video${queueRows.length === 1 ? '' : 's'} waiting to play (it holds up to ${MAX_QUEUE}). You can undo right after.` : `Your queue is empty. It holds up to ${MAX_QUEUE} videos.`}
              >
                <button type="button" className="btn" onClick={clearQueue} disabled={!queueRows.length}>Clear queue</button>
              </Row>
              <Row title="Clear stats" description={watchRows ? 'Removes the watch time Stats counted. You can undo right after.' : 'No watch time counted yet.'}>
                <button type="button" className="btn" onClick={clearStats} disabled={!watchRows}>Clear stats</button>
              </Row>
            </Card>
            <div className="overflow-hidden rounded-2xl border border-danger/50 bg-danger-soft/40">
              <Row
                title={<span className="flex items-center gap-2 text-danger"><AlertIcon size={16} />Delete all data</span>}
                description="Your queue, history, playlists, notes, stats, searches and settings on this device. This can't be undone."
              >
                <button type="button" className="btn btn-danger" onClick={() => setConfirm(true)}><DeleteIcon size={16} />Delete everything</button>
              </Row>
            </div>
          </Section>

          <Section id="backup" Icon={ArchiveIcon} title="Backup & restore" description="Keep a copy of your Calmplay in a file — to move to another browser or device, or just to be safe.">
            <BackupCard />
          </Section>

          <Section id="app" Icon={InfoIcon} title="App" description="Shortcuts, installing and updates.">
            <Card>
              <Row title="Keyboard shortcuts" description="Every shortcut on one screen. Press ? anywhere.">
                <button type="button" className="btn" onClick={() => setShortcutsOpen(true)}><KeyboardIcon size={16} />View shortcuts</button>
              </Row>
              {installState === 'available' || installState === 'manual' || installState === 'ios' ? (
                <Row title="Install Calmplay" description="Open it like an app, in its own window.">
                  <InstallButton />
                </Row>
              ) : null}
              <UpdatesRow />
              {isStandalone() ? (
                <ToggleRow
                  title="Pull down to refresh"
                  description="Pull the page down from the very top to reload the app. Off: pulling down never reloads it — no accidental reloads while you scroll back up."
                  checked={s.pullToRefresh}
                  onChange={set('pullToRefresh')}
                />
              ) : null}
              {isStandalone() ? (
                <ToggleRow
                  title="Ask before reloading"
                  description="While a video is on, ask first when the app is about to reload or close (pull to refresh, closing the window). Off: it never asks. Updates never ask."
                  checked={s.confirmBeforeReload}
                  onChange={set('confirmBeforeReload')}
                />
              ) : null}
            </Card>
          </Section>
        </div>
      </div>

      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Delete all data?"
        footer={(<><button type="button" className="btn btn-ghost" onClick={() => setConfirm(false)}>Cancel</button><button type="button" className="btn btn-danger" onClick={wipe}>Delete everything</button></>)}
      >
        This removes your queue, history, playlists, notes, stats, searches and settings from this device. It can't be undone.
      </Dialog>
    </section>
  );
}

/**
 * Which section is on screen, for the menu highlight. A click on the menu wins for a moment so
 * the highlight doesn't flicker through the sections the smooth scroll passes.
 */
function useSectionSpy() {
  const [active, setActiveState] = useState(SECTIONS[0].id);
  const lockUntil = useRef(0);
  useEffect(() => {
    if (!('IntersectionObserver' in window)) return undefined;
    const visible = new Set();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const id = e.target.id.replace('settings-', '');
        if (e.isIntersecting) visible.add(id); else visible.delete(id);
      }
      if (Date.now() < lockUntil.current) return;
      const first = SECTIONS.find((sec) => visible.has(sec.id));
      if (first) setActiveState(first.id);
    }, { rootMargin: '-12% 0px -55% 0px' });
    for (const sec of SECTIONS) {
      const el = document.getElementById(`settings-${sec.id}`);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, []);
  const setActive = (id, fromClick = false) => {
    if (fromClick) lockUntil.current = Date.now() + 800;
    setActiveState(id);
  };
  return [active, setActive];
}

function Section({ id, Icon, title, description, children }) {
  return (
    <section id={`settings-${id}`} aria-labelledby={`settings-${id}-title`} className="flex scroll-mt-16 flex-col gap-3 @4xl/stage:scroll-mt-2">
      <header className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-secondary-soft text-secondary-soft-ink"><Icon size={18} /></span>
        <div className="min-w-0">
          <h2 id={`settings-${id}-title`} className="m-0 text-base font-bold leading-tight">{title}</h2>
          <p className="m-0 mt-0.5 text-[13px] text-ink-muted">{description}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

/** How much is stored, and whether the browser may clear it on its own when space runs low. */
function StorageRow() {
  const [info, setInfo] = useState(null);
  const [asking, setAsking] = useState(false);
  const load = () => storageInfo().then(setInfo);
  useEffect(() => { load(); }, []);
  if (!info) return null;
  const used = info.usedBytes == null ? null : info.usedBytes < 1024 * 1024
    ? `${Math.max(1, Math.round(info.usedBytes / 1024))} KB`
    : `${(info.usedBytes / (1024 * 1024)).toFixed(1)} MB`;
  async function protect() {
    setAsking(true);
    const ok = await protectStorage();
    setAsking(false);
    await load();
    if (ok) notify.success('Your data is protected', { id: 'storage' });
    else notify.info("The browser didn't allow it yet", { id: 'storage', detail: 'Installing Calmplay as an app usually does it.' });
  }
  return (
    <Row
      title="Storage on this device"
      description={`${used ? `${used} used · ` : ''}${info.persisted
        ? 'Protected: the browser keeps it even when space runs low.'
        : 'Not protected yet: if the disk gets very full, the browser may clear it.'}`}
    >
      {info.persisted
        ? <span className="badge badge-playing"><CheckIcon size={12} />Protected</span>
        : <button type="button" className="btn" onClick={protect} disabled={asking}>Protect</button>}
    </Row>
  );
}

/** Download a backup file; restore one (merge into what's here, or replace it). */
function BackupCard() {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null); // a checked backup waiting for "merge / replace"

  async function backUp() {
    setBusy(true);
    try {
      const n = await downloadBackup();
      notify.success('Backup saved', { id: 'backup', detail: `${n.history} in history · ${n.queue} in queue${n.playlists ? ` · ${n.playlists} playlists` : ''}` });
    } catch {
      notify.warning("Couldn't create the backup", { id: 'backup' });
    } finally { setBusy(false); }
  }

  async function chosen(e) {
    const file = e.target.files?.[0];
    e.target.value = ''; // choosing the same file again still fires
    if (!file) return;
    try {
      setPending(await readBackupFile(file));
    } catch (err) {
      notify.warning("Couldn't restore", { id: 'backup', detail: err.message });
    }
  }

  async function restore(mode) {
    const doc = pending;
    setPending(null);
    setBusy(true);
    try {
      const r = await restoreBackup(doc, mode);
      notify.success(mode === 'replace' ? 'Backup restored' : 'Backup merged', {
        id: 'backup',
        detail: `${r.history} history · ${r.queue} queue${mode === 'merge' ? ' added' : ''}`,
      });
    } catch {
      notify.warning("Couldn't restore that backup", { id: 'backup', detail: 'Nothing was changed.' });
    } finally { setBusy(false); }
  }

  const sum = pending ? summarize(pending) : null;
  const when = sum?.exportedAt ? new Date(sum.exportedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : null;
  return (
    <>
      <Card>
        <Row title="Back up" description="Saves your history, queue, playlists, notes, stats and settings to a file on this device. Videos themselves aren't included — only the links and details.">
          <button type="button" className="btn" onClick={backUp} disabled={busy}><DownloadIcon size={16} />Download backup</button>
        </Row>
        <Row title="Restore" description="Load a Calmplay backup file. You'll choose whether to merge it with what's here or replace it.">
          <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={chosen} aria-label="Backup file" />
          <button type="button" className="btn" onClick={() => fileRef.current?.click()} disabled={busy}><UploadIcon size={16} />Restore from file</button>
        </Row>
      </Card>
      <Dialog
        open={!!pending}
        onClose={() => setPending(null)}
        title="Restore this backup?"
        footer={(
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setPending(null)}>Cancel</button>
            <button type="button" className="btn" onClick={() => restore('replace')}>Replace everything</button>
            <button type="button" className="btn btn-primary" onClick={() => restore('merge')}>Merge</button>
          </>
        )}
      >
        {sum ? (
          <div className="flex flex-col gap-3">
            <p className="m-0">{when ? `Made ${when}. ` : ''}It has {sum.history} video{sum.history === 1 ? '' : 's'} in history, {sum.queue} in the queue{sum.playlists ? `, ${sum.playlists} playlist${sum.playlists === 1 ? '' : 's'}` : ''}{sum.notes ? `, ${sum.notes} note${sum.notes === 1 ? '' : 's'}` : ''} and your settings.</p>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px] text-ink-muted">
              <li><b className="text-ink">Merge</b> keeps everything here and adds what's new.</li>
              <li><b className="text-ink">Replace everything</b> deletes this device's data first.</li>
            </ul>
          </div>
        ) : null}
      </Dialog>
    </>
  );
}

function Card({ children }) {
  return <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">{children}</div>;
}

/** "What it does" on the left, the control on the right; wraps under on narrow screens. */
/**
 * Updates: the version you're on and what the last check found. "Check for updates" always
 * answers (up to date / update ready / couldn't check); when one is ready the button installs it.
 */
function UpdatesRow() {
  const { ready, checking, checkedAt } = useUpdateState();
  const status = ready
    ? 'A new version is ready.'
    : checkedAt ? `Up to date — checked at ${new Date(checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : 'Checked by itself every 30 minutes and when you come back to the app.';
  return (
    <Row title={<>Updates<UpdateDot inline /></>} description={`You're on version ${APP_VERSION}. ${status}`}>
      {ready ? (
        <button type="button" className="btn btn-primary" onClick={applyUpdate}>Update now</button>
      ) : (
        <button type="button" className="btn" onClick={() => checkForUpdate()} disabled={checking} aria-busy={checking || undefined}>
          {checking ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-line-strong border-t-primary" aria-hidden="true" /> : null}
          {checking ? 'Checking…' : 'Check for updates'}
        </button>
      )}
    </Row>
  );
}

function Row({ title, description, htmlFor, children }) {
  const Label = htmlFor ? 'label' : 'div';
  return (
    <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2.5 px-4 py-3">
      <Label htmlFor={htmlFor} className="min-w-0 flex-1 basis-56">
        <span className="block text-sm font-semibold text-ink">{title}</span>
        {description ? <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">{description}</span> : null}
      </Label>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

/** The whole row is the switch: bigger target, one tab stop. */
function ToggleRow({ title, description, checked, onChange, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!!checked}
      onClick={() => onChange(!checked)}
      disabled={disabled}
      className="row flex disabled:cursor-not-allowed disabled:opacity-55 min-h-14 w-full items-center justify-between gap-6 bg-transparent px-4 py-3 text-left"
    >
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-ink">{title}</span>
        {description ? <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">{description}</span> : null}
      </span>
      <span className="switch"><span /></span>
    </button>
  );
}

/** A tiny live picture of the app in that theme (the preview carries its own data-theme). */
function MiniUi() {
  return (
    <span className="flex h-full w-full flex-col bg-bg">
      <span className="h-3 w-full shrink-0 border-b border-line bg-panel" />
      <span className="flex flex-1 gap-1.5 p-2">
        <span className="flex flex-1 flex-col gap-1">
          <span className="flex-1 rounded-sm bg-(--player-bg)" />
          <span className="h-1.5 w-3/4 rounded-full bg-ink/70" />
          <span className="h-1.5 w-1/2 rounded-full bg-ink-muted/60" />
        </span>
        <span className="flex w-1/3 flex-col gap-1 rounded-sm bg-panel p-1">
          <span className="h-2 rounded-sm bg-primary" />
          <span className="h-2 rounded-sm bg-secondary" />
          <span className="h-2 rounded-sm bg-surface-raised" />
        </span>
      </span>
    </span>
  );
}

function ThemePreview({ id }) {
  if (id === 'system') {
    return (
      <span className="theme-preview flex">
        <span data-theme="light" className="relative block w-1/2 overflow-hidden"><span className="absolute inset-y-0 left-0 block w-[200%]"><MiniUi /></span></span>
        <span data-theme="dark" className="relative block w-1/2 overflow-hidden"><span className="absolute inset-y-0 right-0 block w-[200%]"><MiniUi /></span></span>
      </span>
    );
  }
  return <span data-theme={id} className="theme-preview block"><MiniUi /></span>;
}

/**
 * The name box keeps its own text while you type and saves after a short pause (and on blur).
 * Binding the input straight to the database made it lag a step behind and drop keystrokes.
 */
function NameField({ id, value }) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);

  // Pick up outside changes (another tab, "Delete all data") when not typing.
  useEffect(() => { if (!focused.current) setDraft(value); }, [value]);

  useEffect(() => {
    if (draft === value) return undefined;
    const t = setTimeout(() => settingsRepo.set('displayName', draft), 400);
    return () => clearTimeout(t);
  }, [draft, value]);

  return (
    <input
      id={id}
      className="text-input w-64 max-w-full"
      value={draft}
      maxLength={40}
      placeholder="Your name"
      onChange={(e) => setDraft(e.target.value)}
      onFocus={() => { focused.current = true; }}
      onBlur={() => {
        focused.current = false;
        if (draft !== value) settingsRepo.set('displayName', draft);
      }}
    />
  );
}
