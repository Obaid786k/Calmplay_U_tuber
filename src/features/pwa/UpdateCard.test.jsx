import { describe, it, expect, afterEach, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';

vi.mock('@/features/player/PlayerProvider', () => ({ usePlayer: () => ({ current: { id: 'abc' } }) }));
vi.mock('@/features/settings/settingsRepo', () => ({ useSetting: () => [resume] }));
let resume = true;
vi.mock('@/lib/leaveGuard', () => ({ allowLeave: vi.fn() }));

const { default: UpdateCard } = await import('@/features/pwa/UpdateCard');
const { setUpdateReady, connectUpdates, resetUpdates } = await import('@/features/pwa/updateStore');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('UpdateCard (top of Settings)', () => {
  let host; let root;
  afterEach(async () => { await act(async () => { root?.unmount(); }); host?.remove(); resetUpdates(); vi.useRealTimers(); });

  it('shows only while an update is waiting, says the video carries on, and Update applies it', async () => {
    vi.useFakeTimers();
    const apply = vi.fn();
    connectUpdates(undefined, apply);
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await act(async () => { root.render(<UpdateCard />); });
    const card = () => host.querySelector('[data-update-card]');
    expect(card()).toBe(null);
    await act(async () => { setUpdateReady(true); });
    expect(card().textContent).toContain('Update available');
    expect(card().textContent).toContain('your video carries on');
    // "Continue playing on reload" off (the default): it waits where it was, and the card says so.
    resume = false;
    await act(async () => { root.render(<UpdateCard key="again" />); });
    expect(card().textContent).toContain('your place in the video is kept');
    await act(async () => { card().querySelector('button').click(); });
    expect(apply).toHaveBeenCalledWith(true);
    await act(async () => { setUpdateReady(false); });
    expect(card()).toBe(null);
  });
});
