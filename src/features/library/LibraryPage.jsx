import { lazy, Suspense } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useUi } from '@/features/ui/UiProvider';
import HistoryPanel from '@/features/history/HistoryPage';
import PlaylistsPanel from '@/features/playlists/PlaylistsPanel';
import { db } from '@/lib/db';
import { RowSkeletons } from '@/components/ui/EmptyState';
import { BackIcon, HistoryIcon, PlaylistIcon, NoteIcon } from '@/components/icons';

const NotesLibrary = lazy(() => import('@/features/notes/NotesLibrary'));

const TABS = [
  { id: 'history', label: 'History', Icon: HistoryIcon },
  { id: 'playlists', label: 'Playlists', Icon: PlaylistIcon },
  { id: 'notes', label: 'Notes', Icon: NoteIcon },
];

/**
 * Library: everything you keep, as one page with three tabs — History, Playlists and Notes
 * (like YouTube's "You"). The video keeps playing in the mini player.
 */
export default function LibraryPage() {
  const { closePage, libraryTab, setLibraryTab, closePlaylist } = useUi();
  const counts = useLiveQuery(async () => ({ history: await db.history.count(), playlists: await db.playlists.count(), notes: await db.notes.count() }), [], null);
  const tab = libraryTab;

  const choose = (id) => {
    if (id === 'playlists' && tab === 'playlists') closePlaylist(); // the tab again: back to the grid
    setLibraryTab(id);
  };
  const onTabKeys = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = TABS[(TABS.findIndex((t) => t.id === tab) + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length].id;
    choose(next);
    document.getElementById(`library-tab-${next}`)?.focus();
  };

  return (
    <section aria-labelledby="library-title" className="page-in mx-auto flex w-full max-w-300 flex-col gap-5">
      <header className="page-head flex flex-wrap items-center gap-x-3 gap-y-3">
        <button type="button" className="page-back ib ib-ghost" onClick={closePage} aria-label="Back to player" title="Back to player  Esc">
          <BackIcon size={18} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 id="library-title" className="m-0 text-xl font-bold leading-tight tracking-[-0.01em] @xl/stage:text-2xl">Library</h1>
          <p className="m-0 text-[13px] text-ink-muted">Your history, playlists and notes — kept on this device until you delete them</p>
        </div>
        <div role="tablist" aria-label="Library" className="seg w-full grid-cols-3 @xl/stage:w-104" onKeyDown={onTabKeys}>
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              id={`library-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={tab === id}
              aria-controls="library-panel"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => choose(id)}
            >
              <Icon size={16} />{label}
              {counts?.[id] ? <span className="badge badge-count">{counts[id]}</span> : null}
            </button>
          ))}
        </div>
      </header>

      <div id="library-panel" role="tabpanel" aria-labelledby={`library-tab-${tab}`}>
        {tab === 'playlists' ? <PlaylistsPanel /> : tab === 'notes' ? (
          <Suspense fallback={<RowSkeletons count={4} />}><NotesLibrary /></Suspense>
        ) : <HistoryPanel />}
      </div>
    </section>
  );
}
