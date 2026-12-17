/* مريم — service worker خاص بالصفحة، شغال على scope /mariam بس */
const CACHE = "mariam-v1";
const SHELL = [
  "mariam.html",
  "mariam-videos.json",
  "mariam-manifest.json",
  "mariam-icon-192.png",
  "mariam-icon-512.png",
  "mariam-icon-maskable-512.png",
  "mariam-apple-touch-icon.png"
];

self.addEventListener("install", function(e){
  e.waitUntil(
    caches.open(CACHE).then(function(c){ return c.addAll(SHELL); }).then(function(){ return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function(e){
  e.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.map(function(k){
        if (k !== CACHE && k.indexOf("mariam-") === 0) return caches.delete(k);
      }));
    }).then(function(){ return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function(e){
  var req = e.request;
  if (req.method !== "GET") return;
  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf("/mariam") !== 0) return;

  if (req.mode === "navigate"){
    e.respondWith(
      fetch(req).then(function(r){
        var copy = r.clone();
        caches.open(CACHE).then(function(c){ c.put(req, copy); });
        return r;
      }).catch(function(){ return caches.match("mariam.html"); })
    );
    return;
  }

  if (/\.json$/.test(url.pathname)){
    e.respondWith(
      fetch(req).then(function(r){
        var copy = r.clone();
        caches.open(CACHE).then(function(c){ c.put(req, copy); });
        return r;
      }).catch(function(){ return caches.match(req); })
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(function(hit){
      return hit || fetch(req).then(function(r){
        var copy = r.clone();
        caches.open(CACHE).then(function(c){ c.put(req, copy); });
        return r;
      });
    })
  );
});
