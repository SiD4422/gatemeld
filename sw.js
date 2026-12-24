'use strict';

var CACHE_NAME = 'gatemeld-v2';

var PRECACHE_ASSETS = [
  '/manifest.json',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/og-image.png',
  '/nodexi.css',
  '/style.css',
  '/landing.css',
  '/challenges.css',
  '/feedback-tab.css',
  '/nx-config.js',
  '/theme.js',
  '/nav.js',
  '/gates.js',
  '/circuit.js',
  '/subcircuit.js',
  '/canvas.js',
  '/waveform.js',
  '/expr.js',
  '/boolparser.js',
  '/codegen.js',
  '/codepanel.js',
  '/export.js',
  '/ui.js',
  '/deeplink.js',
  '/app.js',
  '/checker.js',
  '/challenges.js',
  '/challenges.json',
  '/challenges-api.js',
  '/progress.js',
  '/cert.js',
  '/circuit-view.js',
  '/cloud.js',
  '/cloudsync.js',
  '/cloud-ui.js',
  '/leaderboard.js',
  '/account.js',
  '/profile.js',
  '/public-profile.js',
  '/login-cloud.js',
  '/verify.js',
  '/feedback-tab.js',
  '/vendor/jspdf.umd.min.js',
  '/vendor/qrcode.js',
  '/vendor/supabase.js'
];

var PRECACHE_PAGES = [
  ['/', '/index.html'],
  ['/simulator', '/simulator.html'],
  ['/challenges', '/challenges.html'],
  ['/kmap', '/kmap.html'],
  ['/learn', '/learn.html'],
  ['/gallery', '/gallery.html'],
  ['/help', '/help.html'],
  ['/about', '/about.html'],
  ['/developer', '/developer.html'],
  ['/leaderboard', '/leaderboard.html'],
  ['/feedback', '/feedback.html'],
  ['/privacy', '/privacy.html'],
  ['/terms', '/terms.html'],
  ['/login', '/login.html'],
  ['/account', '/account.html'],
  ['/verify', '/verify.html'],
  ['/profile', '/profile.html']
];

function cleanResponse(res) {
  if (!res.redirected) return Promise.resolve(res);
  return res.arrayBuffer().then(function (buf) {
    return new Response(buf, {
      status: res.status,
      statusText: res.statusText,
      headers: new Headers(res.headers)
    });
  });
}

function cacheAsset(cache, url) {
  return fetch(new Request(url, { cache: 'reload' }))
    .then(function (res) {
      if (!res || !res.ok || res.type !== 'basic') return;
      return cleanResponse(res).then(function (clean) {
        return cache.put(url, clean);
      });
    })
    .catch(function () {});
}

function cachePagePair(cache, pair) {
  var cleanUrl = pair[0];
  var htmlUrl = pair[1];
  return fetch(new Request(cleanUrl, { cache: 'reload' }))
    .then(function (res) {
      if (res && res.ok && res.type === 'basic') return res;
      return fetch(new Request(htmlUrl, { cache: 'reload' }));
    })
    .then(function (res) {
      if (!res || !res.ok || res.type !== 'basic') return;
      return cleanResponse(res).then(function (clean) {
        return Promise.all([
          cache.put(cleanUrl, clean.clone()),
          cache.put(htmlUrl, clean)
        ]);
      });
    })
    .catch(function () {});
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      var tasks = PRECACHE_ASSETS.map(function (u) { return cacheAsset(cache, u); })
        .concat(PRECACHE_PAGES.map(function (p) { return cachePagePair(cache, p); }));
      return Promise.all(tasks);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(names.map(function (name) {
        return name !== CACHE_NAME ? caches.delete(name) : Promise.resolve();
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function matchCached(cache, request, url) {
  return cache.match(request).then(function (hit) {
    if (hit) return hit;
    return cache.match(url.pathname);
  }).then(function (hit) {
    if (hit) return hit;
    var p = url.pathname;
    if (p.length > 5 && p.slice(-5) === '.html') {
      return cache.match(p === '/index.html' ? '/' : p.slice(0, -5));
    }
    var lastSlash = p.lastIndexOf('/');
    var lastDot = p.lastIndexOf('.');
    if (lastDot <= lastSlash) {
      return cache.match(p === '/' ? '/index.html' : p + '.html');
    }
    return null;
  }).then(function (hit) {
    if (hit) return hit;
    if (request.mode === 'navigate') {
      return cache.match('/').then(function (root) {
        return root || cache.match('/index.html');
      });
    }
    return null;
  });
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (_) { return; }

  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/_vercel/') === 0 || url.pathname.indexOf('/api/') === 0) return;

  event.respondWith(
    fetch(req).then(function (res) {
      if (res && res.status === 200 && res.type === 'basic') {
        var copy = res.clone();
        caches.open(CACHE_NAME).then(function (cache) {
          return cleanResponse(copy).then(function (clean) {
            return cache.put(url.pathname + url.search, clean);
          });
        }).catch(function () {});
      }
      return res;
    }).catch(function () {
      return caches.open(CACHE_NAME).then(function (cache) {
        return matchCached(cache, req, url);
      }).then(function (cached) {
        return cached || Response.error();
      });
    })
  );
});
