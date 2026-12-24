/* Offline shell + per-week offline packs for the English material page.
   Bump VERSION when the shell changes. Week packs live in their own caches
   (em-english-week-01 ... em-english-week-26) so each week downloads and
   deletes on its own. */
const VERSION = 'english-v7';
const CACHE = 'em-english-' + VERSION;
const WEEK_PREFIX = 'em-english-week-';
const META_PATH = '/__week-meta/';
const PAGE = new URL('/english.html', self.location.origin).href;
const SHELL = [
  PAGE,
  new URL('/english-manifest.json', self.location.origin).href,
  new URL('/english-icon-192.png', self.location.origin).href,
  new URL('/english-icon-512.png', self.location.origin).href,
  new URL('/english-icon-maskable-512.png', self.location.origin).href,
  new URL('/english-apple-touch-icon.png', self.location.origin).href
];
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;900&display=swap';
const MEDIA_HOSTS = ['downloads.bbc.co.uk', 'voa-video-ns.akamaized.net', 'voa-video.voanews.eu'];

/* ---------- which requests belong to a week pack ---------- */

function isWeekFile(url) {
  if (url.origin === self.location.origin) {
    if (url.pathname.indexOf('/english/') === 0) return true;
    return /\.(pdf|mp3|m4a|mp4)$/i.test(url.pathname);
  }
  return MEDIA_HOSTS.indexOf(url.hostname) !== -1;
}

/* Index of every URL saved in a week cache, rebuilt at start and whenever the
   page says a week changed. */
let weekIndex = null;
const indexReady = rebuildIndex();

async function rebuildIndex() {
  const set = new Set();
  try {
    const names = await caches.keys();
    for (const name of names) {
      if (name.indexOf(WEEK_PREFIX) !== 0) continue;
      const cache = await caches.open(name);
      const keys = await cache.keys();
      for (const request of keys) set.add(request.url);
    }
  } catch (error) { /* the page can still download again */ }
  weekIndex = set;
  return set;
}

async function matchWeek(href) {
  const set = weekIndex || await indexReady;
  if (set.has(href)) {
    const names = await caches.keys();
    for (const name of names) {
      if (name.indexOf(WEEK_PREFIX) !== 0) continue;
      const cache = await caches.open(name);
      const hit = await cache.match(href, { ignoreVary: true });
      if (hit) return hit;
    }
  }
  // The index can be stale right after a download in another tab: look once more.
  const names = await caches.keys();
  for (const name of names) {
    if (name.indexOf(WEEK_PREFIX) !== 0) continue;
    const cache = await caches.open(name);
    const hit = await cache.match(href, { ignoreVary: true });
    if (hit) { set.add(href); return hit; }
  }
  return null;
}

/* ---------- serve a saved file, with Range support (audio/video seeking) ---------- */

async function rangeResponse(request, cached) {
  const buffer = await cached.arrayBuffer();
  const total = buffer.byteLength;
  const type = cached.headers.get('content-type') || 'application/octet-stream';
  const headers = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store'
  };
  if (new URL(request.url).origin !== self.location.origin) {
    headers['Access-Control-Allow-Origin'] = '*';
  }

  const full = function () {
    const h = Object.assign({}, headers, { 'Content-Length': String(total) });
    return new Response(buffer, { status: 200, statusText: 'OK', headers: h });
  };

  const raw = request.headers.get('range');
  if (!raw) return full();

  const match = /^bytes=(\d*)-(\d*)$/.exec(raw.trim());
  if (!match) return full();

  let start = match[1] === '' ? null : parseInt(match[1], 10);
  let end = match[2] === '' ? null : parseInt(match[2], 10);
  if (start === null && end === null) return full();
  if (start === null) {
    start = Math.max(0, total - end);
    end = total - 1;
  } else if (end === null || end >= total) {
    end = total - 1;
  }
  if (start >= total || start > end) {
    return new Response(null, {
      status: 416,
      statusText: 'Range Not Satisfiable',
      headers: Object.assign({}, headers, { 'Content-Range': 'bytes */' + total })
    });
  }

  const chunk = buffer.slice(start, end + 1);
  return new Response(chunk, {
    status: 206,
    statusText: 'Partial Content',
    headers: Object.assign({}, headers, {
      'Content-Range': 'bytes ' + start + '-' + end + '/' + total,
      'Content-Length': String(chunk.byteLength)
    })
  });
}

async function serveWeekFile(request, url) {
  let cached = null;
  try { cached = await matchWeek(url.href); } catch (error) { cached = null; }
  if (!cached) return fetch(request);
  try {
    return await rangeResponse(request, cached);
  } catch (error) {
    return fetch(request);
  }
}

/* ---------- shell ---------- */

async function cacheFonts(cache) {
  try {
    const cssRequest = new Request(FONT_CSS, { mode: 'cors', credentials: 'omit', cache: 'reload' });
    const cssResponse = await fetch(cssRequest);
    if (!cssResponse || !cssResponse.ok) return;
    const cssText = await cssResponse.clone().text();
    await cache.put(FONT_CSS, cssResponse);
    const urls = Array.from(new Set(
      Array.from(cssText.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)'"]+)\)/g), function (m) { return m[1]; })
    ));
    for (let i = 0; i < urls.length; i += 4) {
      await Promise.all(urls.slice(i, i + 4).map(async function (url) {
        try {
          const r = await fetch(new Request(url, { mode: 'cors', credentials: 'omit', cache: 'reload' }));
          if (r && (r.ok || r.type === 'opaque')) await cache.put(url, r.clone());
        } catch (error) { /* the page still works with a fallback font */ }
      }));
    }
  } catch (error) { /* fonts are optional */ }
}

self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    const cache = await caches.open(CACHE);
    for (const url of SHELL) {
      const response = await fetch(new Request(url, { cache: 'reload' }));
      if (!response || !response.ok) throw new Error('Could not cache: ' + url);
      await cache.put(url, response.clone());
    }
    await cacheFonts(cache);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    const keys = await caches.keys();
    await Promise.all(keys.filter(function (k) { return k.indexOf('em-english-') === 0 && k.indexOf(WEEK_PREFIX) !== 0 && k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
    await rebuildIndex();
    await self.clients.claim();
  })());
});

self.addEventListener('message', function (event) {
  const data = event.data || {};
  if (data.type === 'weeks-changed') event.waitUntil(rebuildIndex());
});

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Audio, video, transcripts and worksheets saved by "نزّلي الأسبوع أوفلاين".
  if (isWeekFile(url)) {
    event.respondWith(serveWeekFile(request, url));
    return;
  }

  // The page itself: fresh when online, cached copy when offline.
  const isPage = (request.mode === 'navigate' || request.destination === 'document') &&
                 url.origin === self.location.origin && url.pathname === '/english.html';
  if (isPage) {
    event.respondWith((async function () {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(new Request(url.href, { cache: 'no-cache' }));
        if (response && response.ok) await cache.put(PAGE, response.clone());
        return response;
      } catch (error) {
        const cached = await cache.match(PAGE);
        if (cached) return cached;
        throw error;
      }
    })());
    return;
  }

  // Icons, manifest and the Cairo font files: cache first.
  const shellPath = url.origin === self.location.origin && SHELL.indexOf(url.href) !== -1;
  const isFont = url.href === FONT_CSS || url.hostname === 'fonts.gstatic.com';
  if (shellPath || isFont) {
    event.respondWith((async function () {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(url.href, { ignoreSearch: true });
      if (cached) return cached;
      const response = await fetch(request);
      if (response && (response.ok || response.type === 'opaque')) await cache.put(url.href, response.clone());
      return response;
    })());
  }
});
