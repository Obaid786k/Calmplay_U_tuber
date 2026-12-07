import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/apiClient';
import { queryKeys } from '@/lib/queryClient';
import { useSetting } from '@/features/settings/settingsRepo';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useQueue } from '@/features/queue/useQueue';
import Thumbnail from '@/components/ui/Thumbnail';
import { PlusIcon } from '@/components/icons';

/**
 * "Popular right now" — shown under the empty player so the first click is easy.
 * `embedded`: just the grid, for a section that brings its own heading (Suggestions).
 */
export default function Trending({ embedded = false }) {
  const [region] = useSetting('regionCode');
  const { playNow } = usePlayer();
  const { add } = useQueue();
  const { data, isLoading, isError } = useQuery({
    queryKey: queryKeys.trending(region),
    queryFn: ({ signal }) => api.trending(region, { signal }),
  });

  if (isError) {
    return embedded ? <div className="text-[13px] text-ink-muted">Nothing to suggest right now.</div> : null;
  }

  const grid = (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
      {isLoading
        ? Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton aspect-video" />)
        : data?.items?.map((v) => (
          <div key={v.id} className="flex flex-col gap-2">
            <Thumbnail video={v} fluid onPlay={() => playNow(v)} />
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="line-clamp-2 text-[13px] font-semibold leading-[18px]">{v.title}</div>
                <div className="truncate text-xs text-ink-muted">{v.channelTitle}</div>
              </div>
              <button type="button" className="ib ib-ghost" onClick={() => add([v])} aria-label={`Add to queue: ${v.title}`} title="Add to queue"><PlusIcon size={16} strokeWidth={2} /></button>
            </div>
          </div>
        ))}
    </div>
  );

  if (embedded) return grid;
  return (
    <section aria-label="Popular right now" className="player-fit player-fit-anim flex flex-col gap-3">
      <h2 className="m-0 text-[15px] font-bold">Popular right now</h2>
      {grid}
    </section>
  );
}
