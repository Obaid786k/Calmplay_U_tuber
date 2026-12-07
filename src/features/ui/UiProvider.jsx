import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { useSettings, settingsRepo } from '@/features/settings/settingsRepo';

const UiContext = createContext(null);

/**
 * Layout state: what the main area shows (the player, or the History / Settings page),
 * which right-panel view is open, whether panels are visible, focus mode, the mini player,
 * the active search and the small "add to queue" popover.
 */
export function UiProvider({ children }) {
  const { settings } = useSettings();
  const [focusMode, setFocusMode] = useState(false);
  const [mainView, setMainViewState] = useState('player'); // player | history | settings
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

  const goTo = useCallback((next) => {
    if (mainViewRef.current === next) return;
    beforeChange.current.forEach((fn) => fn(mainViewRef.current, next));
    mainViewRef.current = next;
    setMainViewState(next);
    if (next === 'player') setMiniHidden(false);
  }, []);

  /** History and Settings are pages in the main area; the video carries on in the mini player. */
  const openHistory = useCallback(() => { goTo('history'); setFocusMode(false); }, [goTo]);
  const openSettings = useCallback(() => { goTo('settings'); setFocusMode(false); }, [goTo]);
  const closePage = useCallback(() => goTo('player'), [goTo]);

  const setView = useCallback((v) => {
    setViewState(v);
    if (v !== 'search') settingsRepo.set('panelView', v);
    settingsRepo.set('rightPanel', true);
    setFocusMode(false);
  }, []);

  const toggleRight = useCallback(() => settingsRepo.set('rightPanel', !rightOpen), [rightOpen]);

  const toggleFocus = useCallback(() => {
    goTo('player'); // focus mode is about the player
    setFocusMode((f) => !f);
  }, [goTo]);

  const runSearch = useCallback((q) => {
    setSearchQuery(q);
    goTo('player'); // results play in the player, so show it
    setView('search');
  }, [goTo, setView]);

  const hideMini = useCallback(() => setMiniHidden(true), []);
  const showMini = useCallback(() => setMiniHidden(false), []);

  const value = useMemo(() => ({
    mainView, openHistory, openSettings, closePage, onBeforeMainViewChange,
    miniHidden, hideMini, showMini,
    panelView, setView, rightOpen, toggleRight,
    focusMode, setFocusMode, toggleFocus,
    searchQuery, runSearch, clearSearch: () => { setSearchQuery(''); setView('queue'); },
    addOpen, setAddOpen,
    shortcutsOpen, setShortcutsOpen,
  }), [mainView, openHistory, openSettings, closePage, onBeforeMainViewChange, miniHidden, hideMini, showMini,
    panelView, setView, rightOpen, toggleRight, focusMode, toggleFocus, searchQuery, runSearch, addOpen, shortcutsOpen]);

  return <UiContext.Provider value={value}>{children}</UiContext.Provider>;
}

export function useUi() {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error('useUi must be used inside <UiProvider>');
  return ctx;
}
