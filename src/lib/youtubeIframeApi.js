import { IFRAME_API_URL, IFRAME_API_TIMEOUT_MS } from '@/config/app';

let pending = null;

/** Loads the YouTube IFrame Player API once, only when the first video is needed. */
export function loadYouTubeIframeApi() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (pending) return pending;

  pending = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = IFRAME_API_URL;
    script.async = true;

    const timer = setTimeout(() => fail(new Error('YT_API_LOAD_FAILED')), IFRAME_API_TIMEOUT_MS);
    function fail(err) {
      clearTimeout(timer);
      script.remove();
      pending = null; // so Retry can try again
      reject(err);
    }

    // The API calls one global function; keep any previous handler working.
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timer);
      if (typeof previous === 'function') previous();
      resolve(window.YT);
    };
    script.onerror = () => fail(new Error('YT_API_LOAD_FAILED'));
    document.head.appendChild(script);
  });
  return pending;
}
