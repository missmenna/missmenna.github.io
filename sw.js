/* Offline shell and thumbnail cache for the videos page. Bump VERSION when its shell changes. */
const VERSION = 'videos-pwa-v10';
const CACHE_NAME = 'em-videos-' + VERSION;
const PAGE_URL = new URL('/videos.html', self.location.origin).href;
const ASSET_URLS = [
  PAGE_URL,
  new URL('/videos-manifest.json', self.location.origin).href,
  new URL('/videos-catalog.json', self.location.origin).href,
  new URL('/videos-icon-192.png', self.location.origin).href,
  new URL('/videos-icon-512.png', self.location.origin).href,
  new URL('/videos-icon-maskable-512.png', self.location.origin).href,
  new URL('/videos-apple-touch-icon.png', self.location.origin).href
];
const SHELL_PATHS = new Set(ASSET_URLS.map(function (url) { return new URL(url).pathname; }));

async function cacheResponse(cache, key, request) {
  const response = await fetch(request);
  if (response && (response.ok || response.type === 'opaque')) await cache.put(key, response.clone());
  return response;
}

async function cacheCatalogThumbnails(cache, html) {
  let catalogText = "";
  try { catalogText = await (await fetch(new URL("/videos-catalog.json", self.location.origin))).text(); } catch (error) {}
  const sourceText = html + catalogText;
  const ids = Array.from(new Set(Array.from(sourceText.matchAll(/"id":"([A-Za-z0-9_-]{11})"/g), function (m) { return m[1]; })));
  const urls = ids.map(function (id) { return 'https://i.ytimg.com/vi/' + id + '/default.jpg'; });
  for (let i = 0; i < urls.length; i += 4) {
    await Promise.all(urls.slice(i, i + 4).map(async function (url) {
      try {
        const request = new Request(url, { mode: 'no-cors', cache: 'reload' });
        const response = await fetch(request);
        if (response && (response.ok || response.type === 'opaque')) {
          await cache.put(request, response.clone());
        }
      } catch (error) {
        // The page and text catalog remain usable if a thumbnail host is unavailable.
      }
    }));
  }
}

self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    const cache = await caches.open(CACHE_NAME);
    let pageText = '';
    for (const url of ASSET_URLS) {
      const response = await fetch(new Request(url, { cache: 'reload' }));
      if (!response || !response.ok) throw new Error('Could not cache app asset: ' + url);
      await cache.put(url, response.clone());
      if (url === PAGE_URL) pageText = await response.clone().text();
    }
    await cacheCatalogThumbnails(cache, pageText);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    const keys = await caches.keys();
    await Promise.all(keys.filter(function (key) { return key.indexOf('em-videos-') === 0 && key !== CACHE_NAME; }).map(function (key) { return caches.delete(key); }));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin === self.location.origin && SHELL_PATHS.has(url.pathname)) {
    event.respondWith((async function () {
      const cache = await caches.open(CACHE_NAME);
      const key = url.pathname === '/videos.html' ? PAGE_URL : url.href;
      const cached = await cache.match(key, { ignoreSearch: true });
      if (url.pathname === '/videos-catalog.json') {
        try { return await cacheResponse(cache, key, new Request(url.href, { cache: 'no-cache' })); }
        catch (error) { if (cached) return cached; throw error; }
      }
      if (cached) {
        event.waitUntil(cacheResponse(cache, key, new Request(url.href, { cache: 'no-cache' })).catch(function () {}));
        return cached;
      }
      try { return await cacheResponse(cache, key, request); }
      catch (error) {
        if (url.pathname === '/videos.html') {
          return new Response('<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>غير متصل</title><body style="font:16px sans-serif;padding:24px">الصفحة لسه ما اتحفظتش على الجهاز. افتحيها مرة واحدة بالإنترنت علشان تشتغل أوفلاين.</body></html>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        }
        return new Response('', { status: 504 });
      }
    })());
    return;
  }

  if (url.origin === 'https://i.ytimg.com' && request.destination === 'image') {
    event.respondWith((async function () {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      const path = url.pathname;
      const defaultUrl = path.indexOf('/mqdefault.jpg') > -1 ? new URL(path.replace('/mqdefault.jpg', '/default.jpg'), url.origin).href : '';
      const fallback = defaultUrl ? await cache.match(new Request(defaultUrl, { mode: 'no-cors' })) : null;
      if (cached) {
        event.waitUntil(cacheResponse(cache, request, request).catch(function () {}));
        return cached;
      }
      try { return await cacheResponse(cache, request, request); }
      catch (error) { return fallback || new Response('', { status: 504 }); }
    })());
  }
});
