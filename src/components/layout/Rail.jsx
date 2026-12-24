import { Fragment } from 'react';
import { HomeIcon, LibraryIcon, SettingsIcon, UserIcon, ChartIcon, QueueListIcon } from '@/components/icons';
import { useQueue } from '@/features/queue/useQueue';
import { useUi } from '@/features/ui/UiProvider';
import { useSetting } from '@/features/settings/settingsRepo';
import { useMonthCount } from '@/features/history/useHistory';
import UpdateDot from '@/features/pwa/UpdateDot';

const ITEMS = [
  { id: 'home', label: 'Home', Icon: HomeIcon, title: 'Home' },
  { id: 'library', label: 'Library', Icon: LibraryIcon, title: 'Library: history, playlists & notes  H' },
  { id: 'stats', label: 'Stats', Icon: ChartIcon, title: 'Stats: your watch time  G' },
  { id: 'settings', label: 'Settings', Icon: SettingsIcon, title: 'Settings  ,' },
];

function initials(name) {
  const words = name.trim().split(/\s+/);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2);
  return letters.toUpperCase();
}

/**
 * Shared by the rail, the phone bar and the profile avatar. Home (history, queue, playlists, Mix
 * for you), Library, Stats and Settings fill the main area; a video keeps playing in the mini
 * player, and the player itself opens when you play something.
 */
function useNav() {
  const { mainView, openLibrary, openSettings, openStats, goHome } = useUi();
  // Home is the landing feed; the player ("watch" view) sits under it, like YouTube's.
  const ACTIVE = { home: ['home', 'player'], library: ['library'], stats: ['stats'], settings: ['settings'] };
  const isActive = (id) => ACTIVE[id].includes(mainView);
  const go = (id) => {
    if (id === 'library') openLibrary();
    else if (id === 'settings') openSettings();
    else if (id === 'stats') openStats();
    else goHome();
  };
  return { isActive, go };
}

/** The Queue button of the phone bar and the tablet rail: the side panel as a bottom sheet. */
function useQueueSheet() {
  const { sheetOpen, setSheetOpen, setView, panelView } = useUi();
  const { rows } = useQueue();
  const toggle = () => {
    if (sheetOpen) { setSheetOpen(false); return; }
    setView(panelView === 'search' ? 'search' : 'queue'); // keep the search results
  };
  return { sheetOpen, toggle, count: rows.length, label: `Queue${rows.length ? ` (${rows.length})` : ''}` };
}
const QueueCount = ({ count }) => (count ? <span aria-hidden="true" className="nav-count">{count > 99 ? '99+' : count}</span> : null);

/**
 * Slim left rail: Home · Library · Stats · Settings, profile at the bottom. Tablets also get Queue
 * (second, as on phones): there's no room for the panel beside the player, so it opens as a sheet.
 */
export default function Rail() {
  const { isActive, go } = useNav();
  const queue = useQueueSheet();
  const [name] = useSetting('displayName');
  const month = useMonthCount();

  return (
    <nav aria-label="Main" data-rail className="hidden w-[72px] shrink-0 flex-col items-center gap-1.5 border-r border-line bg-panel px-2 pb-4 pt-3.5 md:flex">
      {ITEMS.map(({ id, label, Icon, title }) => (
        <Fragment key={id}>
          <button type="button" className="rail-item" aria-current={isActive(id) && !queue.sheetOpen} title={title} onClick={() => go(id)}>
            <span className="nav-ind"><Icon size={20} />{id === 'settings' ? <UpdateDot /> : null}</span>
            {label}
          </button>
          {id === 'home' ? (
            <button type="button" className="rail-item lg:hidden" aria-current={queue.sheetOpen} aria-expanded={queue.sheetOpen} aria-label={queue.label} title="Queue" onClick={queue.toggle}>
              <span className="nav-ind"><QueueListIcon size={20} /><QueueCount count={queue.count} /></span>
              Queue
            </button>
          ) : null}
        </Fragment>
      ))}
      <div className="flex-1" />
      <button
        type="button"
        onClick={() => go('settings')}
        title={`${name?.trim() || 'Your profile'} · ${month} video${month === 1 ? '' : 's'} this month`}
        aria-label={name?.trim() ? `Profile: ${name.trim()}` : 'Profile'}
        className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-line bg-primary-soft text-[13px] font-bold text-primary-soft-ink"
      >
        {name?.trim() ? initials(name) : <UserIcon size={18} />}
      </button>
    </nav>
  );
}

/**
 * Phone: the same items as a bottom bar, plus Queue — it opens the side panel as a bottom sheet
 * (queue, recent, chapters, notes) over whatever is on screen.
 */
export function BottomNav() {
  const { isActive, go } = useNav();
  const { sheetOpen, toggle, count, label: queueLabel } = useQueueSheet();
  const [first, ...rest] = ITEMS;
  const item = ({ id, label, Icon }) => (
    <button key={id} type="button" className="rail-item min-w-0 flex-1" aria-current={isActive(id) && !sheetOpen} onClick={() => go(id)}>
      <span className="nav-ind"><Icon size={22} />{id === 'settings' ? <UpdateDot /> : null}</span>
      {label}
    </button>
  );
  return (
    <nav aria-label="Main" data-bottom-nav className="flex shrink-0 justify-around gap-1 border-t border-line bg-panel px-2 pb-[max(env(safe-area-inset-bottom),6px)] pt-1.5 md:hidden">
      {item(first)}
      <button type="button" className="rail-item relative min-w-0 flex-1" aria-current={sheetOpen} aria-expanded={sheetOpen} onClick={toggle} aria-label={queueLabel}>
        <span className="nav-ind">
          <QueueListIcon size={22} />
          <QueueCount count={count} />
        </span>
        Queue
      </button>
      {rest.map(item)}
    </nav>
  );
}
