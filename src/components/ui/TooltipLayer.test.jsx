import { describe, it, expect } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import TooltipLayer, { splitTip } from '@/components/ui/TooltipLayer';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const fire = (el, type, init = {}) => act(async () => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
  if (init.pointerType) Object.defineProperty(e, 'pointerType', { value: init.pointerType });
  el.dispatchEvent(e);
});

describe('splitTip', () => {
  it('splits the shortcut key off the label', () => {
    expect(splitTip('Next  N')).toEqual({ label: 'Next', key: 'N' });
    expect(splitTip('Autoplay next: on  A')).toEqual({ label: 'Autoplay next: on', key: 'A' });
    expect(splitTip('Back to player  Esc')).toEqual({ label: 'Back to player', key: 'Esc' });
    expect(splitTip('Add to queue')).toEqual({ label: 'Add to queue', key: null });
  });
});

describe('TooltipLayer', () => {
  it('replaces the native tooltip with a styled one, then restores the title', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(<><button type="button" title="Repeat this video: off  R">R</button><span id="away">x</span><TooltipLayer /></>);
    });
    const btn = host.querySelector('button');

    await fire(btn, 'pointerover');
    expect(btn.hasAttribute('title')).toBe(false); // no plain browser tooltip on top of ours
    expect(document.querySelector('[role="tooltip"]')).toBe(null); // small delay first
    await wait(400);
    const tip = document.querySelector('[role="tooltip"]');
    expect(tip.textContent).toBe('Repeat this video: offR');
    expect(tip.querySelector('kbd').textContent).toBe('R');
    expect(tip.dataset.show).toBe('true');

    await fire(btn, 'pointerout', { relatedTarget: host.querySelector('#away') });
    expect(document.querySelector('[role="tooltip"]')).toBe(null);
    expect(btn.getAttribute('title')).toBe('Repeat this video: off  R');

    // touch never shows a tip
    await fire(btn, 'pointerover', { pointerType: 'touch' });
    await wait(400);
    expect(document.querySelector('[role="tooltip"]')).toBe(null);
    expect(btn.getAttribute('title')).toBe('Repeat this video: off  R');

    await act(async () => { root.unmount(); });
    host.remove();
  });

  it('shows no label over the video player, nor for plain text that fits', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <>
          <div data-no-tip><iframe title="YouTube video player" src="about:blank" /></div>
          <h1 title="A short title">A short title</h1>
          <span id="away">x</span>
          <TooltipLayer />
        </>,
      );
    });
    for (const el of [host.querySelector('iframe'), host.querySelector('h1')]) {
      const title = el.getAttribute('title');
      await fire(el, 'pointerover');
      expect(el.hasAttribute('title')).toBe(false); // the browser's own label is held back too
      await wait(400);
      expect(document.querySelector('[role="tooltip"]')).toBe(null);
      await fire(el, 'pointerout', { relatedTarget: host.querySelector('#away') });
      expect(el.getAttribute('title')).toBe(title); // put back afterwards
    }
    await act(async () => { root.unmount(); });
    host.remove();
  });
});
