import { CINEMA } from '@/config/app';

/*
  AMBIENT GLOW ENGINE (cinema mode) — the light around the screen, in the video's colours, from
  YouTube's own pictures of the video (no screen capture, no permission prompt).

    1. Frames: YouTube's three automatic stills at about 25 / 50 / 75 % (mq1–3.jpg, 320 × 180;
       else 1–3.jpg, 120 × 90 with the black bars cropped off).
    2. Colour grid: each still → 12 × 6 cells, averaged in OKLab (dull / black pixels count less).
    3. Timeline: Catmull-Rom between the stills (no stop-and-go), held before 25 % and after 75 %.
    4. Render loop: an estimated playback time (advanced while playing, gently corrected from the
       player; a jump > 1.2 s is a seek → fast easing), exponential smoothing towards the target,
       a little per-cell "breathing" while playing, lightness clamped, then drawn into a 12 × 6
       canvas that CSS stretches and blurs.
  Fallbacks: pixels not readable (CORS) → cross-fade the stills themselves; no stills or a live
  stream → no glow. Never throws.
  Pluggable: engine.setSource(fn) — fn(time, duration) returns the target grid (OKLab, 72 × 3).
*/

const G = CINEMA.glow;
const CELLS = G.cols * G.rows;

// ---------- colour: sRGB ↔ OKLab (Björn Ottosson) ----------
const TO_LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i += 1) {
  const c = i / 255;
  TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
const toSrgb = (c) => {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(v * 255)));
};

/** 0–255 sRGB → [L, a, b] OKLab. */
export function srgbToOklab(r, g, b) {
  const lr = TO_LINEAR[r];
  const lg = TO_LINEAR[g];
  const lb = TO_LINEAR[b];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

/** OKLab → 0–255 sRGB (clamped). */
export function oklabToSrgb(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [
    toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
  ];
}

/**
 * RGBA pixels (sampleW × sampleH) → the colour grid: cols × rows cells, each the weighted OKLab
 * average of its pixels (weight 0.15 + chroma × 6, so grey / black areas count less).
 * @returns {Float32Array} CELLS × 3 (L, a, b per cell, row by row)
 */
export function gridFromPixels(data, w = G.sampleW, h = G.sampleH) {
  const out = new Float32Array(CELLS * 3);
  const cw = w / G.cols;
  const ch = h / G.rows;
  for (let cy = 0; cy < G.rows; cy += 1) {
    for (let cx = 0; cx < G.cols; cx += 1) {
      let sl = 0; let sa = 0; let sb = 0; let sw = 0;
      for (let y = Math.floor(cy * ch); y < Math.floor((cy + 1) * ch); y += 1) {
        for (let x = Math.floor(cx * cw); x < Math.floor((cx + 1) * cw); x += 1) {
          const p = (y * w + x) * 4;
          const [L, a, b] = srgbToOklab(data[p], data[p + 1], data[p + 2]);
          const wt = 0.15 + Math.hypot(a, b) * 6;
          sl += L * wt; sa += a * wt; sb += b * wt; sw += wt;
        }
      }
      const o = (cy * G.cols + cx) * 3;
      out[o] = sl / sw; out[o + 1] = sa / sw; out[o + 2] = sb / sw;
    }
  }
  return out;
}

const catmull = (p0, p1, p2, p3, t) => {
  const t2 = t * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t2 * t);
};

/** Where `f` (0–1 of the video) falls among the anchors: segment index i and 0–1 inside it. */
function segment(anchors, f) {
  const n = anchors.length;
  if (n < 2 || f <= anchors[0]) return { i: 0, t: 0 };
  if (f >= anchors[n - 1]) return { i: n - 1, t: 0 };
  let i = 0;
  while (f > anchors[i + 1]) i += 1;
  return { i, t: (f - anchors[i]) / (anchors[i + 1] - anchors[i]) };
}

/**
 * The colour grid at `f` (0–1 of the video): Catmull-Rom through the keyframes, held before the
 * first anchor and after the last.
 */
export function timelineAt(keys, anchors, f, out = new Float32Array(CELLS * 3)) {
  const n = keys.length;
  if (!n) return out;
  const { i, t } = segment(anchors, f);
  if (t === 0) { out.set(keys[i]); return out; }
  const k0 = keys[Math.max(0, i - 1)];
  const k1 = keys[i];
  const k2 = keys[i + 1];
  const k3 = keys[Math.min(n - 1, i + 2)];
  for (let j = 0; j < out.length; j += 1) out[j] = catmull(k0[j], k1[j], k2[j], k3[j], t);
  return out;
}

export const smoothstep = (t) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };

/** Fallback: which two stills to cross-fade at `f`, and how much of the second. */
export function blendAt(count, anchors, f) {
  const { i, t } = segment(anchors.slice(0, count), f);
  return { from: i, to: Math.min(count - 1, i + 1), mix: smoothstep(t) };
}

/** Device class, frame rate and breathing for this device (Settings can't change these). */
export function deviceProfile(win = typeof window !== 'undefined' ? window : undefined) {
  const nav = win?.navigator ?? {};
  const mq = (q) => !!win?.matchMedia?.(q).matches;
  const w = win?.innerWidth ?? 1280;
  const saveData = !!nav.connection?.saveData;
  const lowEnd = (nav.hardwareConcurrency > 0 && nav.hardwareConcurrency <= 4)
    || (nav.deviceMemory > 0 && nav.deviceMemory <= 4) || saveData;
  const phone = w < 640 || (mq('(pointer: coarse)') && Math.min(win?.screen?.width ?? w, win?.screen?.height ?? w) < 600);
  const kind = phone ? 'phone' : w < 1024 ? 'tablet' : 'desktop';
  const reduced = mq('(prefers-reduced-motion: reduce)') || win?.document?.documentElement?.dataset?.motion === 'reduce';
  const fps = lowEnd ? (kind === 'tablet' ? G.fps.tablet.low : G.fps.lowEnd) : G.fps[kind].normal;
  return { kind, fps, lowEnd, saveData, reduced, live: lowEnd || reduced ? 0 : G.live };
}

// ---------- the stills ----------
const still = (id, name) => `https://i.ytimg.com/vi/${id}/${name}.jpg`;

function loadImage(url, cors) {
  return new Promise((resolve) => {
    const img = new Image();
    if (cors) img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** Still n (1–3): mq first, then the small one; CORS first, then without (fallback mode). */
async function loadStill(id, n) {
  const tries = [
    { name: `mq${n}`, min: 300, crop: [0, 0, 320, 180], base: 320 },
    { name: `${n}`, min: 100, crop: [0, 11, 120, 68], base: 120 },
  ];
  for (const { name, min, crop, base } of tries) {
    const url = still(id, name);
    let cors = true;
    let img = await loadImage(url, true);
    if (!img) { cors = false; img = await loadImage(url, false); }
    if (img && img.naturalWidth >= min) {
      const k = img.naturalWidth / base; // same crop if YouTube ever serves a bigger file
      return { img, cors, crop: crop.map((v) => v * k) };
    }
  }
  return null;
}

/** A still's colour grid, or null when its pixels can't be read (CORS: the canvas is tainted). */
function readGrid(frame) {
  if (!frame.cors) return null;
  try {
    const c = document.createElement('canvas');
    c.width = G.sampleW;
    c.height = G.sampleH;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(frame.img, ...frame.crop, 0, 0, G.sampleW, G.sampleH);
    return gridFromPixels(ctx.getImageData(0, 0, G.sampleW, G.sampleH).data);
  } catch { return null; }
}

// Per-cell breathing: a period between breathMin and breathMax s and its own phase.
const BREATH = Array.from({ length: CELLS }, (_, c) => {
  const r = Math.abs(Math.sin(c * 12.9898) * 43758.5453) % 1;
  return { period: G.breathMin + r * (G.breathMax - G.breathMin), phase: c * 2.399963 };
});

/**
 * @param {{ host: HTMLElement, canvases: HTMLCanvasElement[], getTimes: () => ({position:number,duration:number,rate:number}|null) }} opts
 *   host gets data-glow="ready|none" and --glow-k (brightness of the picture → strength).
 */
export function createGlowEngine({ host, canvases, getTimes }) {
  const device = deviceProfile();
  const [main, ...copies] = canvases;
  main.width = G.cols; main.height = G.rows;
  copies.forEach((c) => { c.width = G.cols; c.height = G.rows; });
  let ctx = null;
  try { ctx = main.getContext('2d'); } catch { /* no canvas (tests) */ }
  const pixels = ctx?.createImageData?.(G.cols, G.rows) ?? null;

  let token = 0;
  let keys = [];         // colour grids of the stills (pixel mode)
  let stills = [];       // the stills themselves (fallback mode)
  let anchors = [];
  let mode = 'none';     // grid | blend | none
  let source = null;     // custom source (setSource) or null = the stills' timeline
  let playing = false;
  let est = 0; let duration = 0; let rate = 1;
  let lastSync = 0; let fastUntil = 0; let last = 0; let lastDraw = 0;
  let cur = null; const target = new Float32Array(CELLS * 3); const shown = new Float32Array(CELLS * 3);
  let breath = 0; let k = -1; let raf = 0; let idleTimer = 0;

  const setState = (state) => { if (host) host.dataset.glow = state; };

  function reset() {
    keys = []; stills = []; anchors = []; mode = 'none'; cur = null; est = 0; duration = 0; k = -1;
    setState('none');
  }

  /** Load the stills of a video (null = none, e.g. a live stream). */
  async function load(id) {
    token += 1;
    const mine = token;
    reset();
    if (!id || device.saveData) return;
    const loaded = await Promise.all([1, 2, 3].map((n) => loadStill(id, n)));
    if (mine !== token) return; // another video since
    const ok = loaded.map((f, i) => (f ? { ...f, at: G.anchors[i] } : null)).filter(Boolean);
    if (!ok.length) return;
    const grids = ok.map(readGrid);
    anchors = ok.map((f) => f.at);
    if (grids.every(Boolean)) { keys = grids; mode = 'grid'; } else { stills = ok; mode = 'blend'; }
    sync(performance.now(), true);
    wake();
  }

  /** Playback time: read from the player now and then; jumps are seeks. */
  function sync(now, force = false) {
    if (!force && now - lastSync < G.resyncMs) return;
    lastSync = now;
    const t = getTimes?.();
    if (!t) return;
    duration = t.duration || 0;
    rate = t.rate || 1;
    const diff = t.position - est;
    if (force || Math.abs(diff) > G.seekJump) { est = t.position; fastUntil = now + G.seekEaseMs; } else est += diff * 0.25;
  }

  const hidden = () => document.hidden || !!document.fullscreenElement;

  function frame(now) {
    raf = 0;
    if (mode === 'none' || hidden()) return; // wakes again on visibility / full screen / load
    const dt = Math.min(0.25, Math.max(0, (now - (last || now)) / 1000));
    last = now;
    if (playing) est += dt * rate;
    sync(now);
    if (!(duration > 0)) { setState('none'); schedule(true); return; } // live, or not known yet
    if (now - lastDraw < 1000 / device.fps - 2) { schedule(); return; }
    lastDraw = now;
    if (mode === 'grid') drawGrid(now, dt);
    else drawBlend();
    setState('ready');
    schedule(!playing && settled());
  }

  function drawGrid(now, dt) {
    const f = est / duration;
    if (source) target.set(source(est, duration)); else timelineAt(keys, anchors, f, target);
    if (!cur) cur = Float32Array.from(target); // first picture: no fade from black
    const tau = device.reduced ? G.tauReduced : now < fastUntil ? G.tauSeek : G.tau;
    const a = 1 - Math.exp(-dt / tau);
    for (let j = 0; j < cur.length; j += 1) cur[j] += (target[j] - cur[j]) * a;
    // breathing eases in while playing and out when paused
    breath += ((playing ? device.live : 0) - breath) * (1 - Math.exp(-dt / 0.6));
    const time = now / 1000;
    let sumL = 0;
    for (let c = 0; c < CELLS; c += 1) {
      const o = c * 3;
      const { period, phase } = BREATH[c];
      const w = Math.sin((2 * Math.PI * time) / period + phase) * breath;
      const L = Math.min(G.maxL, Math.max(G.minL, cur[o] * (1 + G.breathL * w)));
      const cs = 1 + G.breathC * Math.sin((2 * Math.PI * time) / period + phase + 1.3) * breath;
      shown[o] = L; shown[o + 1] = cur[o + 1] * cs; shown[o + 2] = cur[o + 2] * cs;
      sumL += L;
    }
    if (pixels && ctx) {
      for (let c = 0; c < CELLS; c += 1) {
        const [r, g, b] = oklabToSrgb(shown[c * 3], shown[c * 3 + 1], shown[c * 3 + 2]);
        pixels.data[c * 4] = r; pixels.data[c * 4 + 1] = g; pixels.data[c * 4 + 2] = b; pixels.data[c * 4 + 3] = 255;
      }
      ctx.putImageData(pixels, 0, 0);
      copy();
    }
    // brighter picture → stronger glow, within a fixed range
    const norm = (sumL / CELLS - G.minL) / (G.maxL - G.minL);
    setK(1 - G.intensityRange + G.intensityRange * Math.max(0, Math.min(1, norm)));
  }

  function drawBlend() {
    if (!ctx) return;
    const { from, to, mix } = blendAt(stills.length, anchors, est / duration);
    const draw = (s, alpha) => { ctx.globalAlpha = alpha; ctx.drawImage(s.img, ...s.crop, 0, 0, G.cols, G.rows); };
    draw(stills[from], 1);
    if (to !== from && mix > 0) draw(stills[to], mix);
    ctx.globalAlpha = 1;
    copy();
    setK(1);
  }

  const copy = () => copies.forEach((c) => {
    try { c.getContext('2d')?.drawImage(main, 0, 0); } catch { /* gone */ }
  });
  const setK = (v) => { if (host && Math.abs(v - k) > 0.01) { k = v; host.style.setProperty('--glow-k', v.toFixed(3)); } };
  const settled = () => !cur || (breath < 0.002 && cur.every((v, j) => Math.abs(target[j] - v) < 0.002));

  /** Next frame; when nothing moves (paused and settled), just look again every so often. */
  function schedule(slow = false) {
    if (raf || idleTimer) return;
    if (slow) idleTimer = setTimeout(() => { idleTimer = 0; raf = requestAnimationFrame(frame); }, G.resyncMs);
    else raf = requestAnimationFrame(frame);
  }
  function wake() {
    clearTimeout(idleTimer); idleTimer = 0;
    if (!raf && mode !== 'none' && !hidden()) { last = 0; raf = requestAnimationFrame(frame); }
  }

  document.addEventListener('visibilitychange', wake);
  document.addEventListener('fullscreenchange', wake);

  return {
    load,
    /** Playing or not: time runs and the light breathes only while playing. */
    setPlaying(on) { playing = !!on; sync(performance.now(), false); wake(); },
    /** Seeked / changed while paused: look at the player again right away. */
    refresh() { lastSync = 0; wake(); },
    /** fn(time, duration) → Float32Array(72 × 3) OKLab target; null = back to the stills. */
    setSource(fn) { source = typeof fn === 'function' ? fn : null; if (source && mode === 'none') mode = 'grid'; wake(); },
    destroy() {
      token += 1;
      cancelAnimationFrame(raf); clearTimeout(idleTimer); raf = 0; idleTimer = 0;
      document.removeEventListener('visibilitychange', wake);
      document.removeEventListener('fullscreenchange', wake);
    },
    get mode() { return mode; },
  };
}
