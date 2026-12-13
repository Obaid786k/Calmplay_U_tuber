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

/**
 * GET a JSON endpoint of our backend. Never call fetch for the API anywhere else.
 * @param {string} path e.g. "/videos?ids=a,b"
 * @param {{ signal?: AbortSignal }} [opts]
 */
export async function apiGet(path, { signal } = {}) {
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
    throw new ApiError({
      status: res.status,
      // A 404 without our error body: there's no API behind this address (no backend yet,
      // e.g. the app alone on a static host) — "not available", not a failure to retry.
      code: e.code ?? (res.status === 404 ? 'NOT_AVAILABLE' : res.status >= 500 ? 'UPSTREAM_ERROR' : 'UNKNOWN'),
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
