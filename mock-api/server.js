// Calmplay mock API — a tiny dependency-free server that follows the API contract the
// frontend expects, so the whole app works before the real backend exists.
// Run: npm run mock:api   (listens on http://localhost:4000)
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { CATALOG, SPECIAL, fullVideo, summary } from './fixtures.js';

const PORT = Number(process.env.PORT || 4000);
const PAGE_SIZE = 8;
const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const oembedCache = new Map();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const latency = () => sleep(150 + Math.random() * 250);

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'Retry-After',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

function fail(res, status, code, message, headers) {
  send(res, status, { error: { code, message, requestId: randomUUID() } }, headers);
}

/** Real title + channel from YouTube's public oEmbed (no API key). 401 = embedding disabled. */
async function oembed(id) {
  if (oembedCache.has(id)) return oembedCache.get(id);
  let result = null;
  try {
    const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (r.ok) {
      const j = await r.json();
      result = { title: j.title, channelTitle: j.author_name, embeddable: true };
    } else if (r.status === 401 || r.status === 403) {
      result = { embeddable: false };
    } else if (r.status === 404 || r.status === 400) {
      result = { notFound: true };
    }
  } catch {
    result = null; // offline: fall back to placeholder details
  }
  if (result) oembedCache.set(id, result);
  return result;
}

async function resolveVideo(id) {
  const special = SPECIAL[id];
  if (special === 'notFound') return null;
  if (special === 'notEmbeddable') return fullVideo({ id, title: 'A video that only plays on YouTube', channelTitle: 'Test channel', embeddable: false, durationSec: 300 });
  if (special === 'live') return fullVideo({ id, title: 'Live test stream', channelTitle: 'Test channel', liveStatus: 'live' });
  if (special === 'upcoming') return fullVideo({ id, title: 'Upcoming premiere', channelTitle: 'Test channel', liveStatus: 'upcoming' });

  const known = CATALOG.find((v) => v.id === id);
  const live = await oembed(id);
  if (live?.notFound && !known) return null;
  const base = known ?? { id, title: 'YouTube video', channelTitle: 'YouTube' };
  return fullVideo({
    ...base,
    title: live?.title ?? base.title,
    channelTitle: live?.channelTitle ?? base.channelTitle,
    embeddable: live?.embeddable ?? base.embeddable ?? true,
    description: base.description || (live?.title ? `${live.title} — by ${live.channelTitle}.` : ''),
  });
}

async function enrichList(list) {
  return Promise.all(list.map(async (v) => {
    const live = await oembed(v.id);
    return summary({ ...v, title: live?.title ?? v.title, channelTitle: live?.channelTitle ?? v.channelTitle, embeddable: live?.embeddable ?? true });
  }));
}

const routes = [
  ['GET', /^\/api\/v1\/health$/, async (req, res) => send(res, 200, { ok: true, mock: true })],

  ['GET', /^\/api\/v1\/videos$/, async (req, res, url) => {
    const ids = (url.searchParams.get('ids') || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!ids.length || ids.length > 50 || ids.some((id) => !ID_RE.test(id))) {
      return fail(res, 400, 'VALIDATION_ERROR', 'ids must be 1–50 video ids');
    }
    const results = await Promise.all(ids.map(resolveVideo));
    send(res, 200, {
      items: results.filter(Boolean),
      notFound: ids.filter((_, i) => !results[i]),
    });
  }],

  ['GET', /^\/api\/v1\/videos\/([^/]+)$/, async (req, res, url, m) => {
    const v = ID_RE.test(m[1]) ? await resolveVideo(m[1]) : null;
    if (!v) return fail(res, 404, 'VIDEO_NOT_FOUND', 'Video not found');
    send(res, 200, v);
  }],

  ['GET', /^\/api\/v1\/search$/, async (req, res, url) => {
    const q = (url.searchParams.get('q') || '').trim();
    if (q.length < 2) return fail(res, 400, 'VALIDATION_ERROR', 'q must be at least 2 characters');
    if (q === '__quota') return fail(res, 429, 'SEARCH_QUOTA_EXHAUSTED', 'Search quota used up for today', { 'Retry-After': '7200' });
    if (q === '__error') return fail(res, 502, 'UPSTREAM_ERROR', 'Upstream failed');
    if (q === '__empty') return send(res, 200, { items: [], nextPageToken: null });
    if (q === '__slow') await sleep(4000);

    // Mock ranking: catalog items whose title matches come first, then the rest.
    const words = q.toLowerCase().split(/\s+/);
    const scored = [...CATALOG].sort((a, b) => score(b) - score(a));
    function score(v) { return words.filter((w) => v.title.toLowerCase().includes(w) || v.channelTitle.toLowerCase().includes(w)).length; }
    const page = Number(url.searchParams.get('pageToken') || 0);
    const slice = scored.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
    const next = (page + 1) * PAGE_SIZE < scored.length ? String(page + 1) : null;
    send(res, 200, { items: await enrichList(slice), nextPageToken: next });
  }],

  ['GET', /^\/api\/v1\/videos\/([^/]+)\/suggestions$/, async (req, res, url, m) => {
    const others = CATALOG.filter((v) => v.id !== m[1]);
    send(res, 200, {
      groups: [
        { id: 'channel', title: 'More from this channel', items: await enrichList(others.slice(0, 3)) },
        { id: 'category', title: 'Popular in this category', items: await enrichList(others.slice(3, 9)) },
      ],
    });
  }],

  ['GET', /^\/api\/v1\/trending$/, async (req, res) => {
    send(res, 200, { items: await enrichList(CATALOG.slice(0, 8)) });
  }],
];

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (req.method === 'OPTIONS') return send(res, 204, {}, { 'Access-Control-Allow-Methods': 'GET' });
  for (const [method, re, handler] of routes) {
    const m = url.pathname.match(re);
    if (m && req.method === method) {
      await latency();
      try {
        return await handler(req, res, url, m);
      } catch (err) {
        console.error(err);
        return fail(res, 500, 'INTERNAL', 'Mock server error');
      }
    }
  }
  fail(res, 404, 'NOT_FOUND', `No route for ${req.method} ${url.pathname}`);
});

server.listen(PORT, () => console.log(`Calmplay mock API on http://localhost:${PORT}/api/v1`));
