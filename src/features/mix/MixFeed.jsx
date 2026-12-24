import { useEffect, useRef, useState, useTransition } from 'react';
import { useMix } from '@/features/mix/useMix';
import VideoCard from '@/components/ui/VideoCard';
import { BookmarkIcon, PlusIcon, RefreshIcon, SparkIcon } from '@/components/icons';

export const MIN_MIX = 3; // fewer than this: not worth showing as a mix — a calm note instead
const KEEP_PAGES_MAX = 8;
const keptPages = new Map(); // where it's shown → pages loaded there (until the app closes)

/**
 * "Mix for you" as an endless list (Home and under the player): `page` cards at a time; when the
 * placeholder cards at the end come within ~600px of the screen the next page renders in their
 * place (in a transition, so scrolling never waits). "New mix" starts again from the first page.
 * `keep` (a name): as many pages as before when you come back, so the page is as long as you left it.
 * `similar`: the videos most like the one playing first. `on`: false while it isn't on screen.
 */
export function useEndlessMix(page = 12, active = true, { keep = null, similar = false, on = true } = {}) {
  const [pages, setPages] = useState(() => (keep && keptPages.get(keep)) || 1);
  const { mix, refresh, hasMore, round, alike, hasHistory } = useMix(page, { pages, similar, on });
  const [, startTransition] = useTransition();
  const moreRef = useRef(null);
  const roundRef = useRef(round);
  useEffect(() => {
    if (roundRef.current === round) return;
    roundRef.current = round;
    setPages(1);
  }, [round]);
  useEffect(() => { if (keep) keptPages.set(keep, Math.min(pages, KEEP_PAGES_MAX)); }, [keep, pages]);
  useEffect(() => {
    const el = moreRef.current;
    if (!active || !hasMore || !el || !('IntersectionObserver' in window)) return undefined;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) startTransition(() => setPages((p) => p + 1));
    }, { rootMargin: '0px 0px 600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [active, hasMore, pages, mix]);
  return { mix, refresh, hasMore, moreRef, page, alike, hasHistory };
}

/** The cards, the placeholders while there's more, and a quiet end line. */
export function MixCards({ feed, onPlay, onSave, onAdd }) {
  const { mix, hasMore, moreRef, page, refresh } = feed;
  return (
    <>
      <div id="mix-list" className="grid grid-cols-2 gap-x-2 gap-y-4 @2xl/stage:grid-cols-3 @5xl/stage:grid-cols-4">
        {mix.map(({ video, reason }) => (
          <VideoCard
            key={video.id}
            video={video}
            onPlay={() => onPlay(video)}
            meta={reason}
            actions={(
              <>
                <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '30px' }} onClick={() => onSave(video)} aria-label={`Save to playlist: ${video.title}`} title="Save to playlist"><BookmarkIcon size={15} /></button>
                <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '30px' }} onClick={() => onAdd(video)} aria-label={`Add to queue: ${video.title}`} title="Add to queue"><PlusIcon size={15} strokeWidth={2} /></button>
              </>
            )}
          />
        ))}
        {hasMore ? (
          <>
            <MixCardSkeleton ref={moreRef} />
            <MixCardSkeleton />
            <MixCardSkeleton className="hidden @2xl/stage:flex" />
            <MixCardSkeleton className="hidden @5xl/stage:flex" />
          </>
        ) : null}
      </div>
      {!hasMore && mix.length > page ? (
        <div className="flex items-center justify-center gap-2 py-2 text-xs text-ink-muted">
          <span>That's everything from your history for now</span>
          <button type="button" className="btn btn-ghost h-8 px-2.5 text-xs" onClick={refresh}><RefreshIcon size={14} />New mix</button>
        </div>
      ) : null}
    </>
  );
}

/** A card-shaped placeholder at the end of the mix while more is on its way. */
export function MixCardSkeleton({ ref, className = 'flex' }) {
  return (
    <div ref={ref} aria-hidden="true" data-mix-more className={`${className} flex-col gap-2 p-1.5`}>
      <span className="skeleton aspect-video w-full rounded-[9px]" />
      <span className="skeleton h-3 w-4/5" />
      <span className="skeleton h-2.5 w-1/2" />
    </div>
  );
}

/**
 * No suggestions (yet): a calm note in place of the cards — what they're made from, and how to
 * get some. `compact`: one line (under the player).
 */
export function MixEmpty({ hasHistory, compact = false }) {
  const text = hasHistory
    ? 'Watch a few more videos — or save some to a playlist — and your mix fills up here.'
    : 'Suggestions are made on this device from what you watch. Play a few videos (paste a link or search) and they show up here.';
  if (compact) {
    return (
      <div role="status" data-mix-empty className="mix-empty mix-empty-compact">
        <SparkIcon size={15} />
        <span><span className="font-semibold text-ink">No suggestions yet</span> · {text}</span>
      </div>
    );
  }
  return (
    <div role="status" data-mix-empty className="mix-empty">
      <span className="mix-empty-icon" aria-hidden="true"><SparkIcon size={20} /></span>
      <div className="min-w-0">
        <div className="text-sm font-semibold text-ink">No suggestions yet</div>
        <p className="m-0 mt-0.5 text-[13px] leading-relaxed text-ink-muted">{text}</p>
      </div>
    </div>
  );
}
