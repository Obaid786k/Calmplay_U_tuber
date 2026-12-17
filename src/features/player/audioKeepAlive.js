/*
  Keeps the sound output "awake" while Calmplay is playing, so Bluetooth earbuds / speakers don't
  swallow the first second of a video.

  Why: Android (and Windows) put the audio output to sleep ~3 s after the last sound. Between two
  videos (loading the next one) or before the first one starts there is no sound, the Bluetooth
  link goes to sleep, and waking it again takes about a second — the video starts silent and the
  voice comes in late. While a video is loading, buffering or playing (and a few seconds after it
  stops, the gap before the next one) a tone far below hearing (20 Hz at -80 dB) plays through
  Web Audio. It takes no audio focus, never shows a "playing" badge and never mixes into what you hear.

  Not on iPhone / iPad: there Web Audio follows the silent switch and can change how the video's
  sound behaves. Nothing runs until the first tap / key / earbud press (browsers require one).
*/

const AWAKE_AFTER_MS = 8000; // after the video stops: covers the gap until the next one starts
const LEVEL = 0.0001;        // -80 dBFS

let ctx = null;
let sleepTimer = 0;
let wanted = false;

function isApple() {
  if (typeof navigator === 'undefined') return true;
  return /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Call from a tap / key / earbud press: creates the (silent) output once it's allowed. */
export function primeKeepAlive() {
  if (ctx || isApple() || typeof window === 'undefined') return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try {
    ctx = new AC({ latencyHint: 'playback' });
    const tone = ctx.createOscillator();
    tone.frequency.value = 20;
    const gain = ctx.createGain();
    gain.gain.value = LEVEL;
    tone.connect(gain).connect(ctx.destination);
    tone.start();
    if (!wanted) ctx.suspend().catch(() => {});
  } catch {
    ctx = null;
  }
}

/** true while a video is loading / buffering / playing; false when it stops (sleeps a bit later). */
export function keepAwake(on) {
  wanted = !!on;
  if (!ctx) return;
  clearTimeout(sleepTimer);
  if (on) {
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    return;
  }
  sleepTimer = setTimeout(() => { if (!wanted && ctx?.state === 'running') ctx.suspend().catch(() => {}); }, AWAKE_AFTER_MS);
}

/** For tests. */
export function keepAliveState() {
  return { primed: !!ctx, wanted, state: ctx?.state ?? null };
}
