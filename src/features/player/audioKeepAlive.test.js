import { describe, it, expect, vi } from 'vitest';

describe('audioKeepAlive (Bluetooth: the output stays awake while playing)', () => {
  it('waits for a gesture, runs while playing, sleeps a while after it stops', async () => {
    vi.useFakeTimers();
    const calls = [];
    class FakeCtx {
      constructor() { this.state = 'running'; calls.push('new'); this.destination = {}; }
      createOscillator() { return { frequency: {}, connect: (g) => g, start: () => calls.push('tone') }; }
      createGain() { const g = { gain: {}, connect: () => g }; return g; }
      resume() { this.state = 'running'; calls.push('resume'); return Promise.resolve(); }
      suspend() { this.state = 'suspended'; calls.push('suspend'); return Promise.resolve(); }
    }
    window.AudioContext = FakeCtx;
    const { primeKeepAlive, keepAwake, keepAliveState } = await import('@/features/player/audioKeepAlive');

    keepAwake(true);                       // no gesture yet: nothing made
    expect(keepAliveState().primed).toBe(false);
    primeKeepAlive();                      // first tap
    expect(calls).toEqual(['new', 'tone']); // wanted already: stays running
    keepAwake(false);
    vi.advanceTimersByTime(7000);
    expect(keepAliveState().state).toBe('running'); // the gap before the next video: still awake
    keepAwake(true);                       // next video loading
    vi.advanceTimersByTime(10000);
    expect(keepAliveState().state).toBe('running');
    keepAwake(false);
    vi.advanceTimersByTime(8100);
    expect(keepAliveState().state).toBe('suspended'); // stopped for good: output sleeps
    keepAwake(true);
    expect(keepAliveState().state).toBe('running');
    primeKeepAlive();                      // once only
    expect(calls.filter((c) => c === 'new')).toHaveLength(1);
    delete window.AudioContext;
    vi.useRealTimers();
  });
});
