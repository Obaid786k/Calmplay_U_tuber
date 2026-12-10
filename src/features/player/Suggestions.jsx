import { useEffect, useRef } from 'react';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useSetting } from '@/features/settings/settingsRepo';
import { useUi } from '@/features/ui/UiProvider';
import { useQueue } from '@/features/queue/useQueue';
import { useMix } from '@/features/mix/useMix';
import { usePlaylistActions } from '@/features/playlists/usePlaylists';
import VideoCard from '@/components/ui/VideoCard';
import { ChevronDownIcon, SparkIcon, PlayIcon, RefreshIcon, PlusIcon, BookmarkIcon } from '@/components/icons';

const MIN_MIX = 3; // fewer than this: not worth a section yet

/**
 * "Mix for you", under the now-playing block, same width as the player — suggestions made on
 * this device from your history and playlists (features/mix). Folded by default: only a slim
 * bar shows and the player keeps the space. Scroll / swipe down past the player (or click the
 * bar) and it opens; the player eases a little smaller (index.css reads data-suggestions) so the
 * first row of cards shows; the rest scrolls inside <main>.
 */
export default function Suggestions() {
  const { current, playNow } = usePlayer();
  const { mainView, focusMode, openSave } = useUi();
  const [openSetting, setOpen] = useSetting('showSuggestions');
  const { add } = useQueue();
  const { playVideos } = usePlaylistActions();
  const { mix, refresh } = useMix(12);
  const ref = useRef(null);
  const open = !!openSetting || !current; // nothing playing: the mix is the best place to start
  const visible = mainView === 'player' && !focusMode && mix && mix.length >= MIN_MIX;

  // "Swipe below to see suggestions": a scroll / swipe down while the bar is on screen opens it.
  useEffect(() => {
    if (!visible || open) return undefined;
    let touchY = null;
    const barOnScreen = () => {
      const r = ref.current?.getBoundingClientRect();
      return !!r && r.top < window.innerHeight && r.bottom > 0;
    };
    const onWheel = (e) => { if (e.deltaY > 8 && barOnScreen()) setOpen(true); };
    const onTouchStart = (e) => { touchY = e.touches[0]?.clientY ?? null; };
    const onTouchMove = (e) => {
      const y = e.touches[0]?.clientY;
      if (touchY != null && y != null && touchY - y > 40 && barOnScreen()) { touchY = null; setOpen(true); }
    };
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
    };
  }, [visible, open, setOpen]);

  if (!visible) return null;
  const videos = mix.map((m) => m.video);

  return (
    <section ref={ref} aria-label="Mix for you" data-suggestions={open ? 'open' : 'closed'} className="player-fit player-fit-anim flex flex-col gap-3">
      {!open ? (
        <button type="button" className="mix-bar" aria-expanded="false" aria-controls="mix-list" onClick={() => setOpen(true)} title="Show Mix for you (or scroll down)">
          <SparkIcon size={16} />
          <span className="font-semibold text-ink">Mix for you</span>
          <span className="hidden text-ink-muted sm:inline">· {mix.length} from your history</span>
          <ChevronDownIcon size={16} strokeWidth={2} />
        </button>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-soft-ink"><SparkIcon size={17} /></span>
              <div className="min-w-0">
                <h2 className="m-0 text-[15px] font-bold leading-tight">Mix for you</h2>
                <p className="m-0 truncate text-xs text-ink-muted">Made on this device from your history and playlists</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button type="button" className="btn btn-primary h-9" onClick={() => playVideos(videos)}><PlayIcon size={15} />Play mix</button>
              <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '36px' }} onClick={refresh} aria-label="New mix" title="New mix"><RefreshIcon size={17} /></button>
              {current ? (
                <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '36px' }} onClick={() => setOpen(false)} aria-expanded="true" aria-controls="mix-list" aria-label="Hide Mix for you" title="Hide — the player gets the space">
                  <ChevronDownIcon size={18} className="rotate-180" />
                </button>
              ) : null}
            </div>
          </div>
          <div id="mix-list" className="grid grid-cols-2 gap-x-2 gap-y-4 @2xl/stage:grid-cols-3 @5xl/stage:grid-cols-4">
            {mix.map(({ video, reason }) => (
              <VideoCard
                key={video.id}
                video={video}
                onPlay={() => playNow(video)}
                meta={reason}
                actions={(
                  <>
                    <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '30px' }} onClick={() => openSave([video])} aria-label={`Save to playlist: ${video.title}`} title="Save to playlist"><BookmarkIcon size={15} /></button>
                    <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '30px' }} onClick={() => add([video])} aria-label={`Add to queue: ${video.title}`} title="Add to queue"><PlusIcon size={15} strokeWidth={2} /></button>
                  </>
                )}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
