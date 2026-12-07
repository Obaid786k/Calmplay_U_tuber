import { lazy, Suspense } from 'react';
import { useUi } from '@/features/ui/UiProvider';
import { useQueue } from '@/features/queue/useQueue';
import QueueView from '@/features/queue/QueueView';
import { RowSkeletons } from '@/components/ui/EmptyState';
import { PanelIcon } from '@/components/icons';

// Less-used views load on demand to keep the first load small.
const RecentView = lazy(() => import('@/features/history/RecentView'));
const SearchView = lazy(() => import('@/features/search/SearchView'));

/** Queue · Recent tabs, plus Search results while searching. History and Settings are pages. */
export default function RightPanel() {
  const { panelView, setView, toggleRight } = useUi();
  const { rows } = useQueue();
  const tabbed = panelView === 'queue' || panelView === 'recent';

  return (
    <aside aria-label="Side panel" className="flex min-h-[420px] w-full shrink-0 flex-col gap-3.5 border-t border-line bg-panel px-3.5 py-4 lg:min-h-0 lg:w-[372px] lg:border-l lg:border-t-0">
      {tabbed ? (
        <div className="flex items-center gap-2">
          <div role="tablist" aria-label="Panel sections" className="seg flex-1 grid-cols-2">
            <button type="button" role="tab" aria-selected={panelView === 'queue'} onClick={() => setView('queue')}>
              Queue{rows.length ? <span className="badge badge-count">{rows.length}</span> : null}
            </button>
            <button type="button" role="tab" aria-selected={panelView === 'recent'} onClick={() => setView('recent')}>Recent</button>
          </div>
          <button type="button" className="ib ib-md ib-ghost hidden lg:inline-flex" onClick={toggleRight} aria-label="Hide panel" title="Hide panel  ]">
            <PanelIcon size={18} />
          </button>
        </div>
      ) : null}

      <div role={tabbed ? 'tabpanel' : undefined} className="flex min-h-0 flex-1 flex-col">
        {panelView === 'queue' ? <QueueView /> : null}
        <Suspense fallback={<RowSkeletons count={4} />}>
          {panelView === 'recent' ? <RecentView /> : null}
          {panelView === 'search' ? <SearchView /> : null}
        </Suspense>
      </div>
    </aside>
  );
}
