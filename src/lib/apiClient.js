import { API_BASE_URL, API_TIMEOUT_MS } from '@/config/app';

export class ApiError extends Error {
  constructor({ status = 0, code = 'UNKNOWN', message = 'Request failed', retryAfterSec = null, requestId = null }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
    this.requestId = requestId;
  }
}

// Set by the first "no API at this address" answer (see below). From then on every call fails the
// same way at once: on a phone each extra round trip only delayed playback (a pasted link waited
// for its details before it started). Kept until the page is reloaded.
let unavailable = null;

/** Forget a "not available" answer (tests; a page reload does the same). */
export function resetApiAvailability() { unavailable = null; }

/**
 * GET a JSON endpoint of our backend. Never call fetch for the API anywhere else.
 * @param {string} path e.g. "/videos?ids=a,b"
 * @param {{ signal?: AbortSignal }} [opts]
 */
export async function apiGet(path, { signal } = {}) {
  if (unavailable) throw new ApiError(unavailable);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('Timeout', 'TimeoutError')), API_TIMEOUT_MS);
  const onAbort = () => controller.abort(signal.reason);
  signal?.addEventListener('abort', onAbort, { once: true });

  let res;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    const timedOut = controller.signal.reason?.name === 'TimeoutError';
    throw new ApiError({
      code: timedOut ? 'TIMEOUT' : 'NETWORK',
      message: timedOut ? 'The request took too long' : 'Network error',
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }

  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const e = body?.error ?? {};
    const retryAfter = Number(res.headers.get('Retry-After'));
    // Our API's codes look like VIDEO_NOT_FOUND. A 404 without one — no body, or a host's own
    // ({"error":{"code":"404"}} from Vercel when JSON is asked for; "NOT_FOUND" elsewhere) — means
    // there's no API behind this address yet: "not available", not a failure to retry.
    const ours = typeof e.code === 'string' && /^[A-Z][A-Z_]+$/.test(e.code) && e.code !== 'NOT_FOUND';
    if (res.status === 404 && !ours) {
      unavailable = { status: 404, code: 'NOT_AVAILABLE', message: e.message ?? res.statusText };
      throw new ApiError(unavailable);
    }
    throw new ApiError({
      status: res.status,
      code: e.code ?? (res.status >= 500 ? 'UPSTREAM_ERROR' : 'UNKNOWN'),
      message: e.message ?? res.statusText,
      retryAfterSec: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
      requestId: e.requestId ?? null,
    });
  }
  return body;
}

// Endpoint helpers — the whole API surface the frontend uses.
export const api = {
  videos: (ids, opts) => apiGet(`/videos?ids=${ids.map(encodeURIComponent).join(',')}`, opts),
  search: ({ q, pageToken, regionCode, safeSearch }, opts) => {
    const p = new URLSearchParams({ q, regionCode, safeSearch });
    if (pageToken) p.set('pageToken', pageToken);
    return apiGet(`/search?${p}`, opts);
  },
  trending: (regionCode, opts) => apiGet(`/trending?${new URLSearchParams({ regionCode })}`, opts),
};
