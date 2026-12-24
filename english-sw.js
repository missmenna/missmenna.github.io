/* Offline shell for the English material page. Bump VERSION when the shell changes. */
const VERSION = 'english-v1';
const CACHE = 'em-english-' + VERSION;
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
    await Promise.all(keys.filter(function (k) { return k.indexOf('em-english-') === 0 && k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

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
