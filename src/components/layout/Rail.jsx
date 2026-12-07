import { HomeIcon, HistoryIcon, SettingsIcon } from '@/components/icons';
import { useUi } from '@/features/ui/UiProvider';
import { useSetting } from '@/features/settings/settingsRepo';
import { useMonthCount } from '@/features/history/useHistory';

const ITEMS = [
  { id: 'home', label: 'Home', Icon: HomeIcon, title: 'Home' },
  { id: 'history', label: 'History', Icon: HistoryIcon, title: 'History  H' },
  { id: 'settings', label: 'Settings', Icon: SettingsIcon, title: 'Settings  ,' },
];

function initials(name) {
  const words = (name || 'You').trim().split(/\s+/);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2);
  return letters.toUpperCase();
}

/**
 * Shared by the rail, the phone bar and the profile avatar. History and Settings are pages in
 * the main area (the video keeps playing in the mini player); Home goes back to the player.
 */
function useNav() {
  const { mainView, openHistory, openSettings, closePage } = useUi();
  const ACTIVE = { home: 'player', history: 'history', settings: 'settings' };
  const isActive = (id) => mainView === ACTIVE[id];
  const go = (id) => {
    if (id === 'history') openHistory();
    else if (id === 'settings') openSettings();
    else closePage();
  };
  return { isActive, go };
}

/** Slim left rail: Home · History · Settings, profile at the bottom. */
export default function Rail() {
  const { isActive, go } = useNav();
  const [name] = useSetting('displayName');
  const month = useMonthCount();

  return (
    <nav aria-label="Main" className="hidden w-[72px] shrink-0 flex-col items-center gap-1.5 border-r border-line bg-panel px-2 pb-4 pt-3.5 md:flex">
      {ITEMS.map(({ id, label, Icon, title }) => (
        <button key={id} type="button" className="rail-item" aria-current={isActive(id)} title={title} onClick={() => go(id)}>
          <Icon size={20} />
          {label}
        </button>
      ))}
      <div className="flex-1" />
      <button
        type="button"
        onClick={() => go('settings')}
        title={`${name} · ${month} video${month === 1 ? '' : 's'} this month`}
        aria-label={`Profile: ${name}`}
        className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-line bg-primary-soft text-[13px] font-bold text-primary-soft-ink"
      >
        {initials(name)}
      </button>
    </nav>
  );
}

/** Phone: the same three items as a bottom bar. */
export function BottomNav() {
  const { isActive, go } = useNav();
  return (
    <nav aria-label="Main" data-bottom-nav className="flex shrink-0 justify-around border-t border-line bg-panel px-2 pb-[max(env(safe-area-inset-bottom),6px)] pt-1.5 md:hidden">
      {ITEMS.map(({ id, label, Icon }) => (
        <button key={id} type="button" className="rail-item w-20" aria-current={isActive(id)} onClick={() => go(id)}>
          <Icon size={20} />
          {label}
        </button>
      ))}
    </nav>
  );
}
