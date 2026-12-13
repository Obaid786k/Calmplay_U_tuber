import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useSettings, settingsRepo } from '@/features/settings/settingsRepo';
import { SHEET } from '@/config/app';

/** Phones show the side panel as a bottom sheet: anything that shows the panel opens it there. */
const onPhone = () => typeof window !== 'undefined' && window.innerWidth < SHEET.breakpoint;

/**
 * Leaving cinema mode: a short cross-fade (View Transitions, Chrome / Edge) instead of a jump cut
 * from the dark room to the app. Entering has its own animations (lights, screen, controls).
 * Plain switch when unsupported, in full screen, or with reduced motion.
 */
function softly(update) {
  const reduce = document.documentElement.dataset.motion === 'reduce'
    || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (typeof document.startViewTransition !== 'function' || document.fullscreenElement || reduce) { update(); return; }
  document.documentElement.dataset.vt = 'cinema-out';
  const vt = document.startViewTransition(() => flushSync(update));
  vt.finished.finally(() => { delete document.documentElement.dataset.vt; });
}

const UiContext = createContext(null);

/**
 * Layout state: what the main area shows (the player, or the Library / Settings / Browse / Stats page),
 * which right-panel view is open, whether panels are visible, cinema mode (focusMode), the mini player,
 * the active search and the small "add to queue" popover.
 */
export function UiProvider({ children }) {
  const { settings } = useSettings();
  const [focusMode, setFocusMode] = useState(false);
  const [mainView, setMainViewState] = useState('player'); // player | library | settings | browse | stats
  const [libraryTab, setLibraryTab] = useState('history'); // history | playlists | notes
  const [openPlaylistId, setOpenPlaylistId] = useState(null); // a playlist open in the Library
  const [saveVideos, setSaveVideos] = useState(null);       // "Save to playlist" dialog: the videos
  // On top of the side panel: Chapters (O) or Notes (Shift+N); the queue folds under it.
  const [sideTop, setSideTop] = useState(null); // null | 'chapters' | 'notes'
  const sideTopRef = useRef(null);
  const [sheetOpen, setSheetOpen] = useState(false); // phones: the side panel as a bottom sheet
  const [miniHidden, setMiniHidden] = useState(false);     // mini player closed until back to the player
  const [searchQuery, setSearchQuery] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [view, setViewState] = useState(null); // null = use the saved one

  // The panel only holds Queue, Recent and Search. Older versions saved 'history' / 'settings'.
  const saved = { history: 'recent', settings: 'queue', search: 'queue' }[settings.panelView] ?? settings.panelView;
  const panelView = view ?? saved;
  const rightOpen = settings.rightPanel;

  // Listeners called synchronously *before* the main view changes, while the DOM still shows
  // the old layout — the player dock uses this to measure its start rect for the FLIP animation.
  const mainViewRef = useRef('player');
  const beforeChange = useRef(new Set());
  const onBeforeMainViewChange = useCallback((fn) => {
    beforeChange.current.add(fn);
    return () => beforeChange.current.delete(fn);
  }, []);

  const lastPageRef = useRef('library'); // the page under the player when it's pulled down (phones)
  const goTo = useCallback((next) => {
    if (mainViewRef.current === next) return;
    beforeChange.current.forEach((fn) => fn(mainViewRef.current, next));
    mainViewRef.current = next;
    if (next !== 'player') lastPageRef.current = next;
    setMainViewState(next);
    if (next === 'player') setMiniHidden(false);
  }, []);

  /**
   * Library (History + Playlists), Settings and Browse are pages in the main area; the video
   * carries on in the mini player.
   */
  const openLibrary = useCallback((tab) => {
    if (tab) setLibraryTab(tab);
    setOpenPlaylistId(null);
    goTo('library');
    setFocusMode(false);
  }, [goTo]);
  const openHistory = useCallback(() => openLibrary('history'), [openLibrary]);
  const openPlaylist = useCallback((id) => {
    setLibraryTab('playlists');
    setOpenPlaylistId(id);
    goTo('library');
    setFocusMode(false);
  }, [goTo]);
  const closePlaylist = useCallback(() => setOpenPlaylistId(null), []);
  /** I: the video shrinks to the mini player and Browse gets the whole space — I again: back. */
  const toggleBrowse = useCallback(() => {
    setFocusMode(false);
    goTo(mainViewRef.current === 'browse' ? 'player' : 'browse');
  }, [goTo]);
  /** Chapters or Notes on top of the side panel (the panel opens if hidden — a sheet on phones). */
  const toggleTop = useCallback((which, open) => {
    const isOpen = sideTopRef.current === which;
    const next = typeof open === 'boolean' ? open : !isOpen;
    if (!next && !isOpen) return;
    sideTopRef.current = next ? which : null;
    setSideTop(sideTopRef.current);
    if (next) { settingsRepo.set('rightPanel', true); setFocusMode(false); if (onPhone()) setSheetOpen(true); }
  }, []);
  /** O / the Chapters button. */
  const toggleChapters = useCallback((open) => toggleTop('chapters', open), [toggleTop]);
  /** Shift+N / the Notes button. */
  const toggleNotes = useCallback((open) => toggleTop('notes', open), [toggleTop]);
  const openSave = useCallback((videos) => { if (videos?.length) setSaveVideos(videos); }, []);
  const closeSave = useCallback(() => setSaveVideos(null), []);
  const openSettings = useCallback(() => { goTo('settings'); setFocusMode(false); }, [goTo]);
  const openStats = useCallback(() => { goTo('stats'); setFocusMode(false); }, [goTo]);
  const closePage = useCallback(() => goTo('player'), [goTo]);
  /** Phones, pulling the big player down: it becomes the mini player over the last page (Library at first). */
  const minimizePlayer = useCallback(() => { setFocusMode(false); goTo(lastPageRef.current); }, [goTo]);

  const setView = useCallback((v) => {
    setViewState(v);
    // Asked to show the queue / recent while Chapters / Notes fold them into a bar: unfold to half.
    if (sideTopRef.current) settingsRepo.set('chaptersLayout', 'split');
    if (onPhone()) setSheetOpen(true);
    if (v !== 'search') settingsRepo.set('panelView', v);
    settingsRepo.set('rightPanel', true);
    setFocusMode(false);
  }, []);

  const toggleRight = useCallback(() => settingsRepo.set('rightPanel', !rightOpen), [rightOpen]);

  const focusRef = useRef(false);
  focusRef.current = focusMode;
  /** Cinema mode on / off (T, the buttons, Esc). Leaving it cross-fades. */
  const setCinema = useCallback((on) => {
    if (!on) { if (focusRef.current) softly(() => setFocusMode(false)); return; }
    goTo('player'); // cinema mode is about the player
    setFocusMode(true);
  }, [goTo]);
  const toggleFocus = useCallback(() => setCinema(!focusRef.current), [setCinema]);

  const runSearch = useCallback((q) => {
    setSearchQuery(q);
    goTo('player'); // results play in the player, so show it
    setView('search');
  }, [goTo, setView]);

  const hideMini = useCallback(() => setMiniHidden(true), []);
  const showMini = useCallback(() => setMiniHidden(false), []);

  const value = useMemo(() => ({
    mainView, openHistory, openSettings, openStats, closePage, minimizePlayer, onBeforeMainViewChange,
    libraryTab, setLibraryTab, openLibrary, openPlaylistId, openPlaylist, closePlaylist, toggleBrowse,
    saveVideos, openSave, closeSave, sideTop, chaptersOpen: sideTop === 'chapters', notesOpen: sideTop === 'notes', toggleChapters, toggleNotes,
    sheetOpen, setSheetOpen,
    miniHidden, hideMini, showMini,
    panelView, setView, rightOpen, toggleRight,
    focusMode, setFocusMode, setCinema, toggleFocus,
    searchQuery, runSearch, clearSearch: () => { setSearchQuery(''); setView('queue'); },
    addOpen, setAddOpen,
    shortcutsOpen, setShortcutsOpen,
  }), [mainView, openHistory, openSettings, openStats, closePage, minimizePlayer, onBeforeMainViewChange,
    libraryTab, openLibrary, openPlaylistId, openPlaylist, closePlaylist, toggleBrowse, saveVideos, openSave, closeSave, sideTop, toggleChapters, toggleNotes, sheetOpen, miniHidden, hideMini, showMini,
    panelView, setView, rightOpen, toggleRight, focusMode, setCinema, toggleFocus, searchQuery, runSearch, addOpen, shortcutsOpen]);

  return <UiContext.Provider value={value}>{children}</UiContext.Provider>;
}

export function useUi() {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error('useUi must be used inside <UiProvider>');
  return ctx;
}
