import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useSettings, settingsRepo } from '@/features/settings/settingsRepo';
import { SHEET } from '@/config/app';
import { createBackStack } from '@/features/ui/backStack';

/** Phones and tablets show the side panel as a bottom sheet: anything that shows the panel opens it there. */
const sheetSize = () => typeof window !== 'undefined' && window.innerWidth < SHEET.breakpoint;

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
 * Layout state: what the main area shows — Home (the landing feed: history, queue, playlists, Mix
 * for you), the player (the "watch" view, opened when you play something), or the Library /
 * Settings / Stats page —
 * which right-panel view is open, whether panels are visible, cinema mode (focusMode), the mini player,
 * the active search and the small "add to queue" popover.
 */
export function UiProvider({ children }) {
  const { settings } = useSettings();
  const [focusMode, setFocusMode] = useState(false);
  const [mainView, setMainViewState] = useState('home'); // home | player | library | settings | stats
  const [libraryTab, setLibraryTab] = useState('history'); // history | playlists | notes
  const [openPlaylistId, setOpenPlaylistId] = useState(null); // a playlist open in the Library
  const [saveVideos, setSaveVideos] = useState(null);       // "Save to playlist" dialog: the videos
  // On top of the side panel: Chapters (O) or Notes (Shift+N); the queue folds under it.
  const [sideTop, setSideTop] = useState(null); // null | 'chapters' | 'notes'
  const sideTopRef = useRef(null);
  const [sheetOpen, setSheetOpenState] = useState(false); // phones, tablets: the side panel as a bottom sheet
  const sheetOpenRef = useRef(false);
  const setSheetOpen = useCallback((open) => { sheetOpenRef.current = open; setSheetOpenState(open); }, []);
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
  const mainViewRef = useRef('home');
  const beforeChange = useRef(new Set());
  const onBeforeMainViewChange = useCallback((fn) => {
    beforeChange.current.add(fn);
    return () => beforeChange.current.delete(fn);
  }, []);

  const lastPageRef = useRef('home');   // the view under the player when it's pulled down (phones)
  const lastBaseRef = useRef('home');   // where a page's Back returns to: Home or the player
  // Whether a video is loaded (told by the player): the player view only exists with one.
  const hasVideoRef = useRef(false);
  const goTo = useCallback((target) => {
    if (mainViewRef.current === target) return;
    beforeChange.current.forEach((fn) => fn(mainViewRef.current, target));
    mainViewRef.current = target;
    if (target !== 'player') lastPageRef.current = target;
    if (target === 'home' || target === 'player') lastBaseRef.current = target;
    setMainViewState(target);
    if (target === 'player') setMiniHidden(false);
  }, []);
  // The video is gone (everything reset) while the player is open: back to Home, never an empty player.
  const reportVideo = useCallback((on) => {
    hasVideoRef.current = !!on;
    if (!on && mainViewRef.current === 'player') goTo('home');
  }, [goTo]);
  /** Home or the player — whichever you came from (Home when nothing is loaded). */
  const base = () => (lastBaseRef.current === 'player' && hasVideoRef.current ? 'player' : 'home');

  /**
   * Home, Library (History + Playlists), Stats and Settings are pages in the main area; the video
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
  /** I / the "Mini player" button: the video shrinks to the mini player over Home — I again: big. */
  const toggleBrowse = useCallback(() => {
    setFocusMode(false);
    goTo(mainViewRef.current === 'home' && hasVideoRef.current ? 'player' : 'home');
  }, [goTo]);
  /** The player ("watch" view): when you play something, or tap / expand the mini player. */
  const openPlayer = useCallback(() => { if (hasVideoRef.current) goTo('player'); }, [goTo]);
  /** Home (the bottom bar / rail, the logo): the landing feed; a video carries on in the mini player. */
  const goHome = useCallback(() => { setFocusMode(false); goTo('home'); }, [goTo]);
  /** Chapters or Notes on top of the side panel (the panel opens if hidden — a sheet on phones and tablets). */
  const toggleTop = useCallback((which, open) => {
    const isOpen = sideTopRef.current === which;
    const next = typeof open === 'boolean' ? open : !isOpen;
    if (!next && !isOpen) return;
    sideTopRef.current = next ? which : null;
    setSideTop(sideTopRef.current);
    if (next) { settingsRepo.set('rightPanel', true); setFocusMode(false); if (sheetSize()) setSheetOpen(true); }
  }, [setSheetOpen]);
  /** O / the Chapters button. */
  const toggleChapters = useCallback((open) => toggleTop('chapters', open), [toggleTop]);
  /** Shift+N / the Notes button. */
  const toggleNotes = useCallback((open) => toggleTop('notes', open), [toggleTop]);
  const openSave = useCallback((videos) => { if (videos?.length) setSaveVideos(videos); }, []);
  const closeSave = useCallback(() => setSaveVideos(null), []);
  const openSettings = useCallback(() => { goTo('settings'); setFocusMode(false); }, [goTo]);
  const openStats = useCallback(() => { goTo('stats'); setFocusMode(false); }, [goTo]);
  /** Back / Esc from a page: to Home or the player, whichever it was opened from. On Home: the player. */
  const closePage = useCallback(() => {
    if (mainViewRef.current === 'home') { if (hasVideoRef.current) goTo('player'); return; }
    goTo(base());
  }, [goTo]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Phones, pulling the big player down: it becomes the mini player over the last page (Library at first). */
  const minimizePlayer = useCallback(() => { setFocusMode(false); goTo(lastPageRef.current); }, [goTo]);

  const setView = useCallback((v) => {
    setViewState(v);
    // Search results, and the queue opened as a sheet, get the whole panel: Chapters / Notes left
    // open on top of it from before would take half (on a phone: most) of the room.
    if (v === 'search' || (sheetSize() && !sheetOpenRef.current)) { sideTopRef.current = null; setSideTop(null); }
    // Asked to show the queue / recent while Chapters / Notes fold them into a bar: unfold to half.
    if (sideTopRef.current) settingsRepo.set('chaptersLayout', 'split');
    if (sheetSize()) setSheetOpen(true);
    if (v !== 'search') settingsRepo.set('panelView', v);
    settingsRepo.set('rightPanel', true);
    setFocusMode(false);
  }, [setSheetOpen]);

  const toggleRight = useCallback(() => {
    if (sheetSize()) { setSheetOpen(!sheetOpenRef.current); return; }
    settingsRepo.set('rightPanel', !rightOpen);
  }, [rightOpen, setSheetOpen]);

  const focusRef = useRef(false);
  focusRef.current = focusMode;
  /** Cinema mode on / off (T, the buttons, Esc). Leaving it cross-fades. */
  const setCinema = useCallback((on) => {
    if (!on) { if (focusRef.current) softly(() => setFocusMode(false)); return; }
    if (!hasVideoRef.current) return; // nothing to watch yet
    goTo('player'); // cinema mode is about the player
    setFocusMode(true);
  }, [goTo]);
  const toggleFocus = useCallback(() => setCinema(!focusRef.current), [setCinema]);

  const runSearch = useCallback((q) => {
    setSearchQuery(q);
    // Results show in the side panel: from a page, back to Home (or the player if one is on).
    if (mainViewRef.current !== 'home' && mainViewRef.current !== 'player') goTo(base());
    setView('search');
  }, [goTo, setView]);

  // ---------- Back (phone button / gesture, browser arrow): the screen before (backStack.js) ----------
  const place = mainView === 'library' && libraryTab === 'playlists' && openPlaylistId ? `playlist:${openPlaylistId}` : mainView;
  const layer = focusMode ? 'cinema' : sheetOpen ? 'sheet' : null;
  const showRef = useRef(null);
  showRef.current = ({ page, layer: on }) => {
    const playlist = page.startsWith('playlist:') ? page.slice('playlist:'.length) : null;
    if (playlist) setLibraryTab('playlists');
    if (playlist || page === 'library') setOpenPlaylistId(playlist);
    goTo(playlist ? 'library' : page === 'player' && !hasVideoRef.current ? 'home' : page);
    setSheetOpen(on === 'sheet' && sheetSize());
    setFocusMode(on === 'cinema' && hasVideoRef.current);
  };
  const backRef = useRef(null);
  useEffect(() => {
    const back = createBackStack({ onBack: (to) => showRef.current(to) });
    backRef.current = back;
    return () => { back.destroy(); backRef.current = null; };
  }, []);
  useEffect(() => { backRef.current?.show(place, layer); }, [place, layer]);
  /** Is this one of the screens you came through? Asked before the new screen joins them. */
  const cameThrough = useCallback((p) => !!backRef.current?.has(p), []);

  const hideMini = useCallback(() => setMiniHidden(true), []);
  const showMini = useCallback(() => setMiniHidden(false), []);

  const value = useMemo(() => ({
    mainView, place, cameThrough, openHistory, openSettings, openStats, closePage, minimizePlayer, onBeforeMainViewChange,
    openPlayer, goHome, reportVideo,
    libraryTab, setLibraryTab, openLibrary, openPlaylistId, openPlaylist, closePlaylist, toggleBrowse,
    saveVideos, openSave, closeSave, sideTop, chaptersOpen: sideTop === 'chapters', notesOpen: sideTop === 'notes', toggleChapters, toggleNotes,
    sheetOpen, setSheetOpen,
    miniHidden, hideMini, showMini,
    panelView, setView, rightOpen, toggleRight,
    focusMode, setFocusMode, setCinema, toggleFocus,
    searchQuery, runSearch, clearSearch: () => { setSearchQuery(''); setView('queue'); },
    addOpen, setAddOpen,
    shortcutsOpen, setShortcutsOpen,
  }), [mainView, place, cameThrough, openHistory, openSettings, openStats, closePage, minimizePlayer, onBeforeMainViewChange,
    openPlayer, goHome, reportVideo,
    libraryTab, openLibrary, openPlaylistId, openPlaylist, closePlaylist, toggleBrowse, saveVideos, openSave, closeSave, sideTop, toggleChapters, toggleNotes, sheetOpen, setSheetOpen, miniHidden, hideMini, showMini,
    panelView, setView, rightOpen, toggleRight, focusMode, setCinema, toggleFocus, searchQuery, runSearch, addOpen, shortcutsOpen]);

  return <UiContext.Provider value={value}>{children}</UiContext.Provider>;
}

/** The same, or null outside a <UiProvider> (the player works on its own in tests). */
export function useUiMaybe() {
  return useContext(UiContext);
}

export function useUi() {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error('useUi must be used inside <UiProvider>');
  return ctx;
}
