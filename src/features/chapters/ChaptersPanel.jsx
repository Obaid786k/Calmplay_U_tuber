import { useEffect, useRef } from 'react';
import { usePlayer, isPlayingStatus } from '@/features/player/PlayerProvider';
import { useUi } from '@/features/ui/UiProvider';
import { useSetting } from '@/features/settings/settingsRepo';
import { useCurrentChapter } from '@/features/chapters/useChapters';
import { useJumpTo } from '@/features/player/useJumpTo';
import { formatDuration } from '@/lib/format';
import { RowSkeletons } from '@/components/ui/EmptyState';
import { ChaptersIcon, CloseIcon, BarsIcon } from '@/components/icons';

/**
 * Chapters, like YouTube's panel: every chapter with its start time; the one playing is marked
 * and fills up as it plays. Click one to jump there. "Sync" keeps the playing chapter in view
 * as the video moves on (off: the list stays where you scrolled it).
 */
export default function ChaptersPanel() {
  const { current: video, status } = usePlayer();
  const { toggleChapters } = useUi();
  const [sync, setSync] = useSetting('chaptersSync');
  const { chapters, loading, current, position } = useCurrentChapter(true);
  const listRef = useRef(null);
  const playing = isPlayingStatus(status);

  // Sync: bring the playing chapter into view whenever it changes (and when Sync is turned on).
  const currentIndex = current?.index ?? -1;
  useEffect(() => {
    if (!sync || currentIndex < 0) return;
    const list = listRef.current;
    const el = list?.querySelector(`[data-chapter="${currentIndex}"]`);
    if (!el || !list) return;
    const top = el.offsetTop - list.offsetTop;
    if (top < list.scrollTop || top + el.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTo({ top: Math.max(0, top - list.clientHeight / 3), behavior: document.documentElement.dataset.motion === 'reduce' ? 'auto' : 'smooth' });
    }
  }, [sync, currentIndex]);

  const jumpTo = useJumpTo();
  const jump = (c) => jumpTo(c.start);

  return (
    <section aria-labelledby="chapters-title" className="flex min-h-0 flex-1 flex-col gap-2.5">
      <div className="flex items-center gap-2 px-1">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary-soft text-secondary-soft-ink"><ChaptersIcon size={17} /></span>
        <div className="min-w-0 flex-1">
          <h2 id="chapters-title" className="m-0 text-[15px] font-bold">Chapters</h2>
          <div className="truncate text-xs text-ink-muted">
            {chapters.length ? `${chapters.length} chapters${current ? ` · now: ${current.title}` : ''}` : video ? 'This video' : 'Nothing playing'}
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={!!sync}
          onClick={() => setSync(!sync)}
          className="chip-switch"
          title={sync ? 'Sync on: the list follows the video' : 'Sync off: the list stays put'}
          disabled={!chapters.length}
        >
          <span className="switch switch-sm"><span /></span>Sync
        </button>
        <button type="button" className="ib ib-ghost" style={{ '--size': '32px' }} onClick={() => toggleChapters(false)} aria-label="Close chapters" title="Close chapters  O">
          <CloseIcon size={15} strokeWidth={2} />
        </button>
      </div>

      <div ref={listRef} className="scroll-y relative -mx-1 min-h-0 flex-1 px-1">
        {loading ? <RowSkeletons count={4} /> : !chapters.length ? (
          <div className="flex flex-col items-center gap-2 px-6 py-8 text-center">
            <span className="text-ink-muted"><ChaptersIcon size={26} /></span>
            <div className="text-sm font-semibold">{video ? 'No chapters in this video' : 'Play a video to see its chapters'}</div>
            <div className="max-w-64 text-[13px] text-ink-muted">Chapters come from timestamps the creator puts in the description (0:00 Intro, 2:15 …).</div>
          </div>
        ) : (
          <ol className="m-0 flex list-none flex-col gap-0.5 p-0" aria-label="Chapter list">
            {chapters.map((c) => {
              const on = current?.index === c.index;
              const done = c.end != null && position >= c.end;
              const fill = on && c.end ? Math.min(1, Math.max(0, (position - c.start) / (c.end - c.start))) : 0;
              return (
                <li key={c.index} data-chapter={c.index}>
                  <button
                    type="button"
                    onClick={() => jump(c)}
                    aria-current={on ? 'true' : undefined}
                    className="chapter-row"
                    title={`Jump to ${formatDuration(c.start) || '0:00'}`}
                  >
                    <span className="chapter-num">{on && playing ? <BarsIcon size={11} /> : c.index + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-[13px] leading-snug ${on ? 'font-bold text-ink' : done ? 'font-medium text-ink-muted' : 'font-semibold text-ink'}`}>{c.title}</span>
                      <span className="mt-1 flex items-center gap-2 text-[11.5px] tabular-nums text-ink-muted">
                        <span className="chapter-time">{formatDuration(c.start) || '0:00'}</span>
                        {c.end ? <span>{formatDuration(c.end - c.start)}</span> : null}
                      </span>
                      {on ? <span className="chapter-progress" aria-hidden="true"><span style={{ transform: `scaleX(${fill})` }} /></span> : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
