import { describe, it, expect, vi } from 'vitest';
import { srgbToOklab, oklabToSrgb, gridFromPixels, timelineAt, blendAt, smoothstep, deviceProfile, createGlowEngine } from './glowEngine';

const W = 96;
const H = 48;
/** An RGBA image W × H painted by fn(x, y) → [r, g, b]. */
const image = (fn) => {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
    const [r, g, b] = fn(x, y);
    d.set([r, g, b, 255], (y * W + x) * 4);
  }
  return d;
};
const cell = (grid, c) => [grid[c * 3], grid[c * 3 + 1], grid[c * 3 + 2]];
const close = (a, b, eps) => a.every((v, i) => Math.abs(v - b[i]) <= eps);
const flat = (L, a, b) => { const g = new Float32Array(72 * 3); for (let c = 0; c < 72; c += 1) g.set([L, a, b], c * 3); return g; };

describe('glow engine: colour', () => {
  it('goes to OKLab and back', () => {
    for (const rgb of [[0, 0, 0], [255, 255, 255], [255, 0, 0], [12, 140, 220], [200, 160, 40]]) {
      expect(close(oklabToSrgb(...srgbToOklab(...rgb)), rgb, 1)).toBe(true);
    }
    expect(srgbToOklab(255, 255, 255)[0]).toBeCloseTo(1, 3);
    expect(srgbToOklab(0, 0, 0)[0]).toBeCloseTo(0, 5);
  });

  it('averages each of the 12 × 6 cells, so left stays left and right stays right', () => {
    const grid = gridFromPixels(image((x) => (x < W / 2 ? [255, 0, 0] : [0, 0, 255])));
    expect(grid).toHaveLength(216);
    expect(close(cell(grid, 0), srgbToOklab(255, 0, 0), 1e-3)).toBe(true);   // top left
    expect(close(cell(grid, 11), srgbToOklab(0, 0, 255), 1e-3)).toBe(true);  // top right
    expect(close(cell(grid, 71), srgbToOklab(0, 0, 255), 1e-3)).toBe(true);  // bottom right
  });

  it('lets dull and black pixels count less than colourful ones', () => {
    // every cell: half black, half red → the average leans to red
    const grid = gridFromPixels(image((x) => (x % 2 ? [0, 0, 0] : [255, 0, 0])));
    const red = srgbToOklab(255, 0, 0);
    const plainMean = red[0] / 2;
    expect(cell(grid, 5)[0]).toBeGreaterThan(plainMean + 0.1);
  });
});

describe('glow engine: timeline', () => {
  const anchors = [0.25, 0.5, 0.75];
  const keys = [flat(0.3, 0, 0), flat(0.6, 0.1, 0), flat(0.4, 0, -0.1)];

  it('holds the first colours before 25 % and the last after 75 %, and passes through each still', () => {
    expect(timelineAt(keys, anchors, 0)[0]).toBeCloseTo(0.3);
    expect(timelineAt(keys, anchors, 0.25)[0]).toBeCloseTo(0.3);
    expect(timelineAt(keys, anchors, 0.5)[0]).toBeCloseTo(0.6);
    expect(timelineAt(keys, anchors, 0.75)[0]).toBeCloseTo(0.4);
    expect(timelineAt(keys, anchors, 1)[2]).toBeCloseTo(-0.1);
  });

  it('moves smoothly between stills (Catmull-Rom, no stop-and-go)', () => {
    const at = (f) => timelineAt(keys, anchors, f)[0];
    expect(at(0.375)).toBeGreaterThan(0.3);
    expect(at(0.375)).toBeLessThan(0.6);
    // no kink at the middle still: the slope just before ≈ the slope just after
    // (straight lines from still to still would jump from +1.2 to −0.8 here)
    const h = 0.001;
    const before = (at(0.5) - at(0.5 - h)) / h;
    const after = (at(0.5 + h) - at(0.5)) / h;
    expect(Math.abs(before - after)).toBeLessThan(0.05);
  });

  it('one still: always that one', () => {
    expect(timelineAt([keys[1]], [0.5], 0.9)[0]).toBeCloseTo(0.6);
  });

  it('fallback (pixels not readable): cross-fades the two neighbouring stills', () => {
    expect(blendAt(3, anchors, 0.1)).toEqual({ from: 0, to: 1, mix: 0 });
    expect(blendAt(3, anchors, 0.375)).toEqual({ from: 0, to: 1, mix: 0.5 });
    expect(blendAt(3, anchors, 0.9)).toEqual({ from: 2, to: 2, mix: 0 });
    expect(smoothstep(0)).toBe(0);
    expect(smoothstep(1)).toBe(1);
  });
});

describe('glow engine: devices', () => {
  const win = ({ w = 1440, cores = 8, memory = 8, saveData = false, coarse = false, reduce = false } = {}) => ({
    innerWidth: w,
    screen: { width: w, height: 900 },
    navigator: { hardwareConcurrency: cores, deviceMemory: memory, connection: { saveData } },
    matchMedia: (q) => ({ matches: (q.includes('coarse') && coarse) || (q.includes('reduce') && reduce) }),
    document: { documentElement: { dataset: {} } },
  });

  it('laptops and monitors: 60 fps with breathing; tablets 60; phones 30', () => {
    expect(deviceProfile(win())).toMatchObject({ kind: 'desktop', fps: 60, live: 1 });
    expect(deviceProfile(win({ w: 800 }))).toMatchObject({ kind: 'tablet', fps: 60 });
    expect(deviceProfile(win({ w: 390, coarse: true }))).toMatchObject({ kind: 'phone', fps: 30 });
  });

  it('low-end devices: 24 fps (tablets 30), no breathing; Save-Data: no glow at all', () => {
    expect(deviceProfile(win({ cores: 4 }))).toMatchObject({ lowEnd: true, fps: 24, live: 0 });
    expect(deviceProfile(win({ w: 800, memory: 2 }))).toMatchObject({ fps: 30, live: 0 });
    expect(deviceProfile(win({ saveData: true }))).toMatchObject({ saveData: true, live: 0 });
    expect(deviceProfile(win({ reduce: true }))).toMatchObject({ reduced: true, live: 0 });
  });
});

describe('glow engine: drawing', () => {
  const fakeCanvas = () => {
    const ctx = {
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: vi.fn(),
      drawImage: vi.fn(),
    };
    return { ctx, el: { width: 0, height: 0, getContext: () => ctx } };
  };
  const until = async (fn) => { for (let i = 0; i < 100 && !fn(); i += 1) await new Promise((r) => setTimeout(r, 20)); return fn(); };

  it('paints the 12 × 6 grid from its source and sets the strength from the brightness', async () => {
    const main = fakeCanvas();
    const wash = fakeCanvas();
    const host = document.createElement('div');
    const engine = createGlowEngine({ host, canvases: [main.el, wash.el], getTimes: () => ({ position: 30, duration: 100, rate: 1 }) });
    expect([main.el.width, main.el.height]).toEqual([12, 6]);
    engine.setSource(() => flat(0.9, 0.05, 0.02)); // bright
    engine.setPlaying(true);
    expect(await until(() => host.dataset.glow === 'ready')).toBe(true);
    expect(main.ctx.putImageData).toHaveBeenCalled();
    expect(wash.ctx.drawImage).toHaveBeenCalledWith(main.el, 0, 0); // the wash copies the glow
    const bright = Number(host.style.getPropertyValue('--glow-k'));
    expect(bright).toBeGreaterThan(0.9);
    engine.destroy();
  });

  it('a live stream (no duration) or no video: no glow, and nothing throws', async () => {
    const main = fakeCanvas();
    const host = document.createElement('div');
    const engine = createGlowEngine({ host, canvases: [main.el], getTimes: () => ({ position: 0, duration: 0, rate: 1 }) });
    await engine.load(null);
    expect(host.dataset.glow).toBe('none');
    engine.setSource(() => flat(0.5, 0, 0));
    engine.setPlaying(true);
    await new Promise((r) => setTimeout(r, 120));
    expect(host.dataset.glow).toBe('none');
    expect(main.ctx.putImageData).not.toHaveBeenCalled();
    engine.destroy();
  });
});
