import { lazy, Suspense, useRef, useState } from 'react';
import { Toaster } from 'sonner';
import TopBar from '@/components/layout/TopBar';
import Rail, { BottomNav } from '@/components/layout/Rail';
import RightPanel from '@/components/layout/RightPanel';
import SideSheet from '@/components/layout/SideSheet';
import PlayerDock from '@/features/player/PlayerDock';
import NowPlaying from '@/features/player/NowPlaying';
import Suggestions from '@/features/player/Suggestions';
import HomePage from '@/features/home/HomePage'; // the landing view: not lazy, it's the first thing you see
import { CinemaBackdrop, CinemaTopBar } from '@/features/player/Cinema';
import OfflineBanner from '@/features/pwa/OfflineBanner';
import UpdatePrompt from '@/features/pwa/UpdatePrompt';
import ShortcutsDialog from '@/features/ui/ShortcutsDialog';
import { ThemeSync, DataUpkeep, ShareHandler, LinkCatcher, WatchLogger, LeaveGuard, PullToRefresh } from '@/features/ui/AppEffects';
import { useShortcuts } from '@/features/ui/useShortcuts';
import { useUi } from '@/features/ui/UiProvider';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useSetting } from '@/features/settings/settingsRepo';
import { useFocusChrome } from '@/features/ui/useFocusChrome';
import { usePageScroll } from '@/features/ui/usePageScroll';
import { RowSkeletons } from '@/components/ui/EmptyState';
import TooltipLayer from '@/components/ui/TooltipLayer';
import { cn } from '@/lib/cn';
import { usePhone } from '@/lib/useMedia';

const LibraryPage = lazy(() => import('@/features/library/LibraryPage'));
const SaveToPlaylistDialog = lazy(() => import('@/features/playlists/SaveToPlaylistDialog'));
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage'));
const StatsPage = lazy(() => import('@/features/stats/StatsPage'));

const TOAST_WIDTH = 300;
const TOAST_GAP = 12;
const TOAST_EDGE = 20; // always the bottom-right corner, small and quick (see notify.jsx)

/** Lift the toasts above the mini player when it sits under them (bottom area, same column). */
function toastOffsets(mini, rightOffset) {
  // Phones show the bottom bar (64px + safe area): toasts start above it at every phone width
  // (the toaster's own phone layout only begins below 600px).
  let bottom = window.innerWidth < 768 ? 80 : 24;
  let mobileBottom = 80;
  if (mini) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const inLowerHalf = mini.top + mini.height > vh / 2;
    const above = Math.round(vh - mini.top + TOAST_GAP);
    const toastLeft = vw - rightOffset - TOAST_WIDTH;
    const toastRight = vw - rightOffset;
    const overlapsColumn = mini.left < toastRight && mini.left + mini.width > toastLeft;
    if (inLowerHalf && overlapsColumn) bottom = Math.max(bottom, above);
    if (inLowerHalf) mobileBottom = Math.max(mobileBottom, above); // phone toasts span the width
  }
  return { bottom, mobileBottom };
}

const PANEL_WIDTH = 372; // the side panel beside the page (from 1024px up)

/**
 * The floating mini player sits over the lower end of the side panel, or of the page (tablets; the
 * panel hidden). What's under it ends above it, so the last rows and their buttons can always be
 * scrolled clear. (On phones it's docked: a fixed room in index.css.) Used in index.css.
 */
function miniClearance(mini, panelShown) {
  const none = { '--mini-clear': '0px', '--mini-clear-page': '0px' };
  if (!mini || window.innerWidth < 768) return none;
  if (window.innerHeight - (mini.top + mini.height) > 120) return none; // moved up: nothing ends there
  const room = `${window.innerHeight - mini.top + 8}px`;
  const pageEnd = window.innerWidth - (panelShown && window.innerWidth >= 1024 ? PANEL_WIDTH : 0);
  return {
    '--mini-clear': mini.left + mini.width > pageEnd ? room : '0px',
    '--mini-clear-page': mini.left < pageEnd - 40 ? room : '0px',
  };
}

export default function App() {
  const { focusMode, rightOpen, mainView, saveVideos } = useUi();
  const { togglePlay, status } = usePlayer();
  const [hideAfter] = useSetting('cinemaHideAfter');
  useShortcuts();
  // A resting mouse lets YouTube's bar hide soon (every view); cinema mode's logo and cursor fade too.
  // Only while it plays — never while paused / ended / waiting.
  useFocusChrome(focusMode, togglePlay, { hold: status !== 'playing' && status !== 'buffering', hideAfter });
  const [miniRect, setMiniRect] = useState(null);
  const phone = usePhone(); // phones: one snackbar at a time
  const columnRef = useRef(null);
  const mainRef = useRef(null);
  usePageScroll(columnRef, mainRef);
  const [saveUsed, setSaveUsed] = useState(false);
  if (saveVideos && !saveUsed) setSaveUsed(true);
  const panelHiddenOnDesktop = focusMode || !rightOpen;
  const pageOpen = mainView !== 'player';
  const toastRight = TOAST_EDGE;
  const { bottom: toastBottom, mobileBottom } = toastOffsets(miniRect, toastRight);

  return (
    <div className="flex h-dvh flex-col overflow-hidden" style={miniClearance(miniRect, !panelHiddenOnDesktop)}>
      {/* Cinema mode (T): a dark theatre around the video — see features/player/Cinema.jsx. */}
      {focusMode ? <CinemaBackdrop /> : null}
      <OfflineBanner />
      {focusMode ? <CinemaTopBar /> : <TopBar />}
      {/* A new version after a deploy: "Update" right here, until you choose (not in cinema mode). */}
      <div className={cn('flex min-h-0 flex-1', focusMode && 'relative z-1')}>
        {!focusMode ? <Rail /> : null}
        <div ref={columnRef} className="scroll-y flex min-w-0 flex-1 flex-col lg:flex-row lg:overflow-hidden">
          {/*
            <main> is the "stage" size container the player measures itself against (.player-fit in
            index.css): container-type: size from lg up, where main has a definite height; inline-size
            below. container-type does not affect the fixed mini player (checked in Chromium).
          */}
          <main ref={mainRef} data-focus={focusMode || undefined} className="flex min-w-0 shrink-0 flex-col gap-4 px-3 pb-6 pt-3 [container-name:stage] @container sm:px-7 sm:pt-5 lg:min-h-0 lg:flex-1 lg:shrink lg:overflow-y-auto lg:@container-size">
            {/*
              The player dock is ALWAYS rendered here, first in <main>. Neither it nor any ancestor is
              ever hidden or transformed; with a page open it floats as the mini player instead
              (position: fixed). Only <NowPlaying /> and the pages are swapped.
            */}
            <PlayerDock onMiniRect={setMiniRect} />
            {/* Cinema mode: just the video — the info and suggestions step aside (player only hidden: never). */}
            <div className={pageOpen || focusMode ? 'hidden' : 'contents'}>
              <NowPlaying />
              <Suggestions />
            </div>
            {mainView === 'home' ? <HomePage /> : null}
            {pageOpen ? (
              <Suspense fallback={<RowSkeletons count={8} />}>
                {mainView === 'library' ? <LibraryPage /> : null}
                {mainView === 'settings' ? <SettingsPage /> : null}
                {mainView === 'stats' ? <StatsPage /> : null}
              </Suspense>
            ) : null}
          </main>
          {!focusMode ? (
            <SideSheet hiddenOnDesktop={panelHiddenOnDesktop}>
              <RightPanel />
            </SideSheet>
          ) : null}
        </div>
      </div>
      {!focusMode ? <BottomNav /> : null}

      <Toaster
        position="bottom-right"
        offset={{ right: toastRight, bottom: toastBottom }}
        mobileOffset={{ bottom: mobileBottom, left: 12, right: 12 }}
        visibleToasts={phone ? 1 : 2}
        gap={8}
        toastOptions={{ unstyled: true }}
      />
      <TooltipLayer />
      <ShortcutsDialog />
      {/* Loaded on first use, then kept: closing can slide away (phones) instead of vanishing. */}
      {saveUsed ? <Suspense fallback={null}><SaveToPlaylistDialog /></Suspense> : null}
      <UpdatePrompt />
      <ThemeSync />
      <DataUpkeep />
      <ShareHandler />
      <LinkCatcher />
      <WatchLogger />
      <LeaveGuard />
      <PullToRefresh />
    </div>
  );
}
