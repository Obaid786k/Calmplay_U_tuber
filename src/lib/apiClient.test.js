import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, resetApiAvailability } from '@/lib/apiClient';
import { friendlyError, shouldRetry } from '@/lib/apiErrors';

const respond = (status, body, type = 'application/json') => vi.fn(async () => new Response(
  typeof body === 'string' ? body : JSON.stringify(body),
  { status, headers: { 'Content-Type': type } },
));

afterEach(() => { vi.unstubAllGlobals(); resetApiAvailability(); });

describe('apiGet without a backend', () => {
  it('a bare 404 (no API at this address, e.g. a static host) is "not available": calm words, no retry', async () => {
    vi.stubGlobal('fetch', respond(404, 'The page could not be found\n\nNOT_FOUND', 'text/plain'));
    const err = await api.search({ q: 'lofi' }).catch((e) => e);
    expect(err.code).toBe('NOT_AVAILABLE');
    expect(err.status).toBe(404);
    expect(friendlyError(err)).toMatch(/isn't available yet.*paste YouTube links/);
    expect(shouldRetry(0, err)).toBe(false);
  });

  it("Vercel's JSON 404 ({error:{code:'404'}}, when JSON is asked for) is \"not available\" too", async () => {
    vi.stubGlobal('fetch', respond(404, { error: { code: '404', message: 'The page could not be found' } }));
    const err = await api.search({ q: 'lofi' }).catch((e) => e);
    expect(err.code).toBe('NOT_AVAILABLE');
    resetApiAvailability();
    vi.stubGlobal('fetch', respond(404, { error: { code: 'NOT_FOUND', message: 'The page could not be found' } }));
    expect((await api.trending('IN').catch((e) => e)).code).toBe('NOT_AVAILABLE');
  });

  it('after "not available" no more requests are sent (a pasted link must not wait for one)', async () => {
    const fetch = respond(404, { error: { code: '404', message: 'The page could not be found' } });
    vi.stubGlobal('fetch', fetch);
    await api.trending('IN').catch(() => {});
    const err = await api.videos(['abcdefghijk']).catch((e) => e);
    expect(err.code).toBe('NOT_AVAILABLE');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("the server's own 404 keeps its code (a video that doesn't exist)", async () => {
    vi.stubGlobal('fetch', respond(404, { error: { code: 'VIDEO_NOT_FOUND', message: 'No such video' } }));
    const err = await api.videos(['abcdefghijk']).catch((e) => e);
    expect(err.code).toBe('VIDEO_NOT_FOUND');
  });

  it('a 5xx is still "YouTube isn\'t answering" (worth a retry)', async () => {
    vi.stubGlobal('fetch', respond(502, 'Bad gateway', 'text/plain'));
    const err = await api.trending('IN').catch((e) => e);
    expect(err.code).toBe('UPSTREAM_ERROR');
    expect(shouldRetry(0, err)).toBe(true);
  });
});
