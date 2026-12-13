import { useEffect } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { api } from '@/lib/apiClient';
import { queryKeys } from '@/lib/queryClient';
import { friendlyError } from '@/lib/apiErrors';
import { useUi } from '@/features/ui/UiProvider';
import { useSettings } from '@/features/settings/settingsRepo';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useQueue } from '@/features/queue/useQueue';
import { recentSearches } from '@/features/search/recentSearches';
import { formatAgo, formatCount } from '@/lib/format';
import VideoRow from '@/components/ui/VideoRow';
import EmptyState, { Overline, RowSkeletons } from '@/components/ui/EmptyState';
import { BackIcon, PlusIcon, SearchIcon, CloseIcon, HistoryIcon, InfoIcon, BookmarkIcon } from '@/components/icons';

/** Search results in the right panel. Only runs on an explicit submit (quota is precious). */
export default function SearchView() {
  const { searchQuery, clearSearch, runSearch, openSave } = useUi();
  const { settings } = useSettings();
  const { playNow } = usePlayer();
  const { add } = useQueue();
  const recent = useLiveQuery(() => recentSearches.list(), [], []);

  const query = useInfiniteQuery({
    queryKey: queryKeys.search(searchQuery, settings.regionCode, settings.safeSearch),
    queryFn: ({ pageParam, signal }) => api.search({ q: searchQuery, pageToken: pageParam, regionCode: settings.regionCode, safeSearch: settings.safeSearch }, { signal }),
    initialPageParam: undefined,
    getNextPageParam: (last) => last.nextPageToken ?? undefined,
    enabled: !!searchQuery,
  });

  useEffect(() => { if (searchQuery) recentSearches.add(searchQuery); }, [searchQuery]);

  const items = query.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center gap-1.5">
        <button type="button" className="ib ib-ghost" onClick={clearSearch} aria-label="Back to queue" title="Back to queue"><BackIcon size={18} /></button>
        <div className="min-w-0">
          <h2 className="m-0 truncate text-[15px] font-bold">{searchQuery ? `Results for “${searchQuery}”` : 'Search'}</h2>
          <div className="text-xs text-ink-muted">Results from YouTube</div>
        </div>
      </div>

      <div className="scroll-y -mx-1 min-h-0 flex-1 px-1">
        {!searchQuery ? (
          recent?.length ? (
            <div className="flex flex-col">
              <div className="flex items-center justify-between"><Overline>Recent searches</Overline><button type="button" className="btn btn-ghost h-7 px-2 text-xs" onClick={() => recentSearches.clear()}>Clear</button></div>
              {recent.map((r) => (
                <div key={r.q} className="row flex items-center gap-2 rounded-lg px-2 py-1.5">
                  <HistoryIcon size={16} />
                  <button type="button" className="min-w-0 flex-1 truncate border-0 bg-transparent p-0 text-left text-[13px]" onClick={() => runSearch(r.q)}>{r.q}</button>
                  <button type="button" className="ib ib-ghost ib-sm" onClick={() => recentSearches.remove(r.q)} aria-label={`Remove ${r.q}`}><CloseIcon size={12} strokeWidth={2} /></button>
                </div>
              ))}
            </div>
          ) : <EmptyState icon={SearchIcon} title="Search YouTube" hint="Type in the search box at the top and press Enter." />
        ) : query.isLoading ? <RowSkeletons count={6} /> : query.isError ? (
          <ErrorCard error={query.error} onRetry={() => query.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState icon={SearchIcon} title={`Nothing found for “${searchQuery}”`} hint="Try different words." />
        ) : (
          <div className="flex flex-col gap-0.5">
            {items.map((v) => (
              <VideoRow
                key={v.id}
                video={v}
                onPlay={() => playNow(v)}
                meta={[v.channelTitle, v.viewCount != null ? `${formatCount(v.viewCount)} views` : null, formatAgo(v.publishedAt)].filter(Boolean).join(' · ')}
                actions={(
                  <>
                    <button type="button" className="ib ib-ghost ib-sec" style={{ '--size': '34px' }} onClick={() => openSave([v])} aria-label={`Save to playlist: ${v.title}`} title="Save to playlist"><BookmarkIcon size={16} /></button>
                    <button type="button" className="ib ib-ghost" style={{ '--size': '34px' }} onClick={() => add([v])} aria-label={`Add to queue: ${v.title}`} title="Add to queue"><PlusIcon size={16} strokeWidth={2} /></button>
                  </>
                )}
              />
            ))}
            {query.hasNextPage ? (
              <button type="button" className="btn mx-auto my-3" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
                {query.isFetchingNextPage ? 'Loading…' : 'Load more'}
              </button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

function ErrorCard({ error, onRetry }) {
  const quota = error?.code === 'SEARCH_QUOTA_EXHAUSTED';
  const off = error?.code === 'NOT_AVAILABLE'; // no backend yet: nothing to retry
  const title = quota ? 'Search is resting for today' : off ? "Search isn't available yet" : "Search didn't work";
  return (
    <div className="m-1 flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
      <div className="flex items-center gap-2 text-sm font-semibold"><span className="text-primary-soft-ink"><InfoIcon size={18} /></span>{title}</div>
      <div className="text-[13px] text-ink-muted">{friendlyError(error)}{quota ? ' You can still paste links.' : ''}</div>
      {!quota && !off ? <button type="button" className="btn self-start" onClick={onRetry}>Try again</button> : null}
    </div>
  );
}
