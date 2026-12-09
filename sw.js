/* ==========================================================================
   Pingmote — sw.js
   Offline-first service worker with Stale-While-Revalidate for app assets
   so Vercel deployments update cleanly without serving stale JS/CSS.
   Cache: pingmote-static-v6
   ========================================================================== */
'use strict';

var CACHE_NAME = 'pingmote-static-v6';
var APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './db.js',
  './app.js',
  './manifest.json',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return Promise.all(APP_SHELL.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () {
          return null;
        });
      }));
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== CACHE_NAME && (key.indexOf('pingmote-') === 0 || key.indexOf('pageping-') === 0)) {
          return caches.delete(key);
        }
        return null;
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  /* Network-first for HTML navigation with offline cache fallback */
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then(function (response) {
        if (response && response.status === 200) {
          var copy = response.clone();
          event.waitUntil(
            caches.open(CACHE_NAME).then(function (cache) {
              return cache.put('./index.html', copy);
            }).catch(function () {})
          );
          return response;
        }
        return caches.match('./index.html', { ignoreSearch: true }).then(function (cached) {
          return cached || response;
        });
      }).catch(function () {
        return caches.match('./index.html', { ignoreSearch: true }).then(function (cached) {
          return cached || new Response(
            '<!doctype html><meta charset="utf-8"><title>Pingmote — Offline</title>' +
            '<body style="font-family:system-ui;background:#F8F6F1;color:#1C1B18;padding:40px;text-align:center">' +
            '<h1>Pingmote is offline</h1><p>Open the app once while online to cache it.</p>',
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        });
      })
    );
    return;
  }

  /* Stale-While-Revalidate for same-origin static assets (JS, CSS, manifest, icons) */
  event.respondWith(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.match(request).then(function (cached) {
        var networkFetch = fetch(request).then(function (response) {
          if (response && response.status === 200 && response.type === 'basic') {
            cache.put(request, response.clone());
          }
          return response;
        }).catch(function () {
          return null;
        });

        if (cached) {
          event.waitUntil(networkFetch);
          return cached;
        }

        return networkFetch.then(function (response) {
          if (response) return response;
          if (request.destination === 'document') {
            return caches.match('./index.html', { ignoreSearch: true });
          }
          return new Response('', { status: 408, statusText: 'Offline' });
        });
      });
    })
  );
});

self.addEventListener('notificationclick', function (event) {
  var data = (event.notification && event.notification.data) || {};
  event.notification.close();

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (var i = 0; i < clientList.length; i++) {
        var client = clientList[i];
        if ('focus' in client) {
          client.postMessage({ type: 'ping-click', id: data.id || null });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('./index.html#/pings');
      }
      return null;
    })
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'skip-waiting') self.skipWaiting();
  if (event.data && event.data.type === 'ping-notify' && self.registration.showNotification) {
    event.waitUntil(
      self.registration.showNotification(event.data.title || 'Pingmote', {
        body: event.data.body || '',
        tag: event.data.tag || 'pingmote',
        renotify: false,
        icon: event.data.icon || './icon-192.png',
        badge: event.data.icon || './icon-192.png',
        data: { id: event.data.id || null },
        requireInteraction: false
      })
    );
  }
});
