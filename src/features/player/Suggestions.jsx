import { usePlayer } from '@/features/player/PlayerProvider';
import { useSetting } from '@/features/settings/settingsRepo';
import Trending from '@/features/player/Trending';
import { ChevronRightIcon } from '@/components/icons';

/**
 * "Up next for you", under the now-playing block, same width as the player.
 * Hidden by default: only a small arrow button shows, and the player uses the space.
 * Opening it makes the player ease a little smaller (index.css reads data-suggestions) so the
 * top of the list shows without scrolling; the rest scrolls inside <main>.
 * For now it shows the Trending list; real suggestions can drop in here later.
 * With nothing playing, NowPlaying already shows Trending, so this renders nothing.
 */
export default function Suggestions() {
  const { current } = usePlayer();
  const [open, setOpen] = useSetting('showSuggestions');
  if (!current) return null;

  return (
    <section aria-label="Suggestions" data-suggestions={open ? 'open' : 'closed'} className="player-fit player-fit-anim flex flex-col gap-3">
      <button
        type="button"
        className="btn h-9 self-center rounded-full px-4"
        aria-expanded={!!open}
        aria-controls="suggestions-list"
        onClick={() => setOpen(!open)}
        title={open ? 'Hide suggestions' : 'Show suggestions'}
      >
        {open ? 'Hide up next' : 'Up next for you'}
        <ChevronRightIcon size={16} strokeWidth={2} className={open ? '-rotate-90' : 'rotate-90'} />
      </button>
      {open ? (
        <div id="suggestions-list" className="flex flex-col gap-3">
          <h2 className="sr-only">Up next for you</h2>
          <Trending embedded />
        </div>
      ) : null}
    </section>
  );
}
