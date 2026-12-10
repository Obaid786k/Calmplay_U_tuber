import { lazy, Suspense } from 'react';
import { useUi } from '@/features/ui/UiProvider';
import { useQueue } from '@/features/queue/useQueue';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useSetting } from '@/features/settings/settingsRepo';
import QueueView from '@/features/queue/QueueView';
import { RowSkeletons } from '@/components/ui/EmptyState';
import { PanelIcon, ChevronDownIcon, AddSquareIcon, HistoryIcon, SearchIcon } from '@/components/icons';

// Less-used views load on demand to keep the first load small.
const RecentView = lazy(() => import('@/features/history/RecentView'));
const SearchView = lazy(() => import('@/features/search/SearchView'));
const ChaptersPanel = lazy(() => import('@/features/chapters/ChaptersPanel'));
const NotesPanel = lazy(() => import('@/features/notes/NotesPanel'));

/**
 * Queue · Recent tabs, plus Search results while searching. History and Settings are pages.
 * With Chapters (O) or Notes (Shift+N) open, they take the top and the tabs move under them —
 * folded into one bar (the default: the top gets the room) or as the lower half (the chevron
 * switches). On phones the whole panel is a bottom sheet (see App.jsx / SideSheet).
 */
export default function RightPanel() {
  const { sideTop, panelView } = useUi();
  const [saved, setLayout] = useSetting('chaptersLayout');
  const layout = panelView === 'search' ? 'split' : saved; // search results always get their half

  return (
    <aside aria-label="Side panel" className="flex min-h-[420px] w-full shrink-0 flex-col gap-3.5 border-t border-line bg-panel px-3.5 py-4 lg:min-h-0 lg:w-[372px] lg:border-l lg:border-t-0">
      {sideTop ? (
        <>
          <div className={`flex min-h-0 flex-col ${layout === 'split' ? 'flex-1 basis-0' : 'flex-1'} max-lg:max-h-[60vh]`}>
            <Suspense fallback={<RowSkeletons count={4} />}>{sideTop === 'notes' ? <NotesPanel /> : <ChaptersPanel />}</Suspense>
          </div>
          <div className="panel-dock" data-layout={layout === 'split' ? 'split' : 'bar'}>
            {layout === 'split' ? (
              <>
                <PanelTabs folded onFold={() => setLayout('bar')} />
                <PanelBody />
              </>
            ) : <DockBar onOpen={() => setLayout('split')} />}
          </div>
        </>
      ) : (
        <>
          <PanelTabs />
          <PanelBody />
        </>
      )}
    </aside>
  );
}

/** Queue | Recent, and the panel's hide button (or, under Chapters, the fold button). */
function PanelTabs({ folded = false, onFold }) {
  const { panelView, setView, toggleRight } = useUi();
  const { rows } = useQueue();
  if (panelView !== 'queue' && panelView !== 'recent') return null;
  return (
    <div className="flex items-center gap-2">
      <div role="tablist" aria-label="Panel sections" className="seg flex-1 grid-cols-2">
        <button type="button" role="tab" aria-selected={panelView === 'queue'} onClick={() => setView('queue')}>
          Queue{rows.length ? <span className="badge badge-count">{rows.length}</span> : null}
        </button>
        <button type="button" role="tab" aria-selected={panelView === 'recent'} onClick={() => setView('recent')}>Recent</button>
      </div>
      {folded ? (
        <button type="button" className="ib ib-md ib-ghost" onClick={onFold} aria-label="Fold the queue into a bar" title="Give the panel above more room">
          <ChevronDownIcon size={18} />
        </button>
      ) : (
        <button type="button" className="ib ib-md ib-ghost hidden lg:inline-flex" onClick={toggleRight} aria-label="Hide panel" title="Hide panel  ]">
          <PanelIcon size={18} />
        </button>
      )}
    </div>
  );
}

function PanelBody() {
  const { panelView } = useUi();
  const tabbed = panelView === 'queue' || panelView === 'recent';
  return (
    <div role={tabbed ? 'tabpanel' : undefined} className="flex min-h-0 flex-1 flex-col">
      {panelView === 'queue' ? <QueueView /> : null}
      <Suspense fallback={<RowSkeletons count={4} />}>
        {panelView === 'recent' ? <RecentView /> : null}
        {panelView === 'search' ? <SearchView /> : null}
      </Suspense>
    </div>
  );
}

/** The queue folded under the chapters: what it holds and what's next; a click unfolds it. */
function DockBar({ onOpen }) {
  const { panelView, sideTop } = useUi();
  const { rows } = useQueue();
  const { queueRow } = usePlayer();
  const above = sideTop === 'notes' ? 'notes' : 'chapters';
  const cur = queueRow ? rows.find((r) => r.id === queueRow.id) : null;
  const from = cur?.position ?? queueRow?.position;
  const next = rows.find((r) => r.id !== queueRow?.id && (from == null || r.position > from)) ?? rows.find((r) => r.id !== queueRow?.id);
  const view = panelView === 'search'
    ? { Icon: SearchIcon, title: 'Search results', sub: 'Open to see them' }
    : panelView === 'recent'
      ? { Icon: HistoryIcon, title: 'Recent', sub: 'Videos you played lately' }
      : { Icon: AddSquareIcon, title: `Queue${rows.length ? ` · ${rows.length}` : ''}`, sub: next ? `Next: ${next.unresolved ? 'YouTube video' : next.title}` : 'Nothing waiting' };
  return (
    <button type="button" className="panel-dock-bar" onClick={onOpen} aria-label={`Show ${view.title.split(' ·')[0].toLowerCase()} below the ${above}`} title={`Show it below the ${above}`}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-raised text-ink-muted"><view.Icon size={17} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-bold text-ink">{view.title}</span>
        <span className="block truncate text-xs text-ink-muted">{view.sub}</span>
      </span>
      <span className="flex h-8 w-8 shrink-0 rotate-180 items-center justify-center text-ink-muted"><ChevronDownIcon size={18} /></span>
    </button>
  );
}
