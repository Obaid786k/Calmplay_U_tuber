import { describe, it, expect, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import ErrorBoundary from '@/components/ui/ErrorBoundary';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('ErrorBoundary', () => {
  it('shows a "Something went wrong" card instead of a blank page, and Try again recovers', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let broken = true;
    function Flaky() {
      if (broken) throw new ReferenceError('PLAYER_MAX_WIDTH is not defined');
      return <p>All good</p>;
    }
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(<ErrorBoundary><Flaky /></ErrorBoundary>); });

    expect(host.querySelector('[role="alert"]')).not.toBe(null);
    expect(host.textContent).toContain('Something went wrong');
    expect(host.textContent).toContain('PLAYER_MAX_WIDTH is not defined');

    broken = false; // e.g. the file was fixed and hot-reloaded
    await act(async () => { [...host.querySelectorAll('button')].find((b) => b.textContent === 'Try again').click(); });
    expect(host.textContent).toBe('All good');

    await act(async () => { root.unmount(); });
    host.remove();
    spy.mockRestore();
  });
});
