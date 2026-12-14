import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const notify = { info: vi.fn(), success: vi.fn(), warning: vi.fn() };
vi.mock('@/lib/notify', () => ({ notify }));
const allowLeave = vi.fn();
vi.mock('@/lib/leaveGuard', () => ({ allowLeave }));

const store = await import('@/features/pwa/updateStore');

/** A service worker registration whose update() finds (or doesn't find) a new version. */
function fakeRegistration({ finds = false, fails = false } = {}) {
  const reg = { waiting: null, installing: null };
  reg.update = vi.fn(async () => {
    if (fails) throw new Error('offline');
    if (finds) reg.waiting = { state: 'installed', addEventListener() {} };
  });
  return reg;
}

beforeEach(() => {
  Object.defineProperty(navigator, 'serviceWorker', { value: { controller: {} }, configurable: true });
});
afterEach(() => {
  store.resetUpdates();
  Object.values(notify).forEach((f) => f.mockClear());
  allowLeave.mockClear();
});

describe('app updates (Settings → Check for updates, the Update banner)', () => {
  it('always answers: up to date, update ready, or could not check', async () => {
    expect(await store.checkForUpdate()).toBe('unsupported');
    expect(notify.info).toHaveBeenCalledWith("Updates can't be checked here", expect.any(Object));

    store.connectUpdates(fakeRegistration());
    expect(await store.checkForUpdate()).toBe('latest');
    expect(notify.success).toHaveBeenCalledWith("You're on the latest version", { id: 'update-check' });

    store.connectUpdates(fakeRegistration({ fails: true }));
    expect(await store.checkForUpdate()).toBe('error');
    expect(notify.warning).toHaveBeenCalledWith("Couldn't check for updates", expect.any(Object));

    store.connectUpdates(fakeRegistration({ finds: true }));
    expect(await store.checkForUpdate({ quiet: true })).toBe('ready'); // the automatic look: no toast, the banner
    expect(notify.info).toHaveBeenCalledTimes(1);
  });

  it('a ready update: "Later" hides the banner, checking again brings it back; Update installs and reloads', async () => {
    const apply = vi.fn();
    store.connectUpdates(fakeRegistration(), apply);
    store.setUpdateReady(true);
    store.dismissUpdate();
    expect(await store.checkForUpdate()).toBe('ready');
    expect(notify.info).toHaveBeenCalledWith('An update is ready', expect.objectContaining({ action: expect.any(Object) }));
    vi.useFakeTimers();
    const reload = vi.fn();
    const loc = window.location;
    Object.defineProperty(window, 'location', { value: { reload }, configurable: true });
    store.applyUpdate();
    expect(allowLeave).toHaveBeenCalled();     // no "Reload?" box for our own reload
    expect(apply).toHaveBeenCalledWith(true);
    vi.advanceTimersByTime(4000);
    expect(reload).toHaveBeenCalled();         // safety net if the new version doesn't take over
    Object.defineProperty(window, 'location', { value: loc, configurable: true });
    vi.useRealTimers();
  });

  it('a version already waiting when the app starts counts as ready at once', async () => {
    const reg = fakeRegistration();
    reg.waiting = { state: 'installed', addEventListener() {} };
    store.connectUpdates(reg);
    expect(await store.checkForUpdate({ quiet: true })).toBe('ready');
    expect(reg.update).not.toHaveBeenCalled(); // already known: no new look needed
  });
});
