import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import UpdateDot from '@/features/pwa/UpdateDot';
import { setUpdateReady, dismissUpdate, resetUpdates } from '@/features/pwa/updateStore';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('UpdateDot', () => {
  let host; let root;
  afterEach(async () => { await act(async () => { root?.unmount(); }); host?.remove(); resetUpdates(); });

  it('shows while an update is waiting (Later keeps it), not otherwise', async () => {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await act(async () => { root.render(<UpdateDot />); });
    const dot = () => host.querySelector('[data-update-dot]');
    expect(dot()).toBe(null);
    await act(async () => { setUpdateReady(true); });
    expect(dot()).not.toBe(null);
    expect(dot().textContent).toContain('update ready');
    await act(async () => { dismissUpdate(); });   // Later on the banner
    expect(dot()).not.toBe(null);
    await act(async () => { setUpdateReady(false); });
    expect(dot()).toBe(null);
  });
});
