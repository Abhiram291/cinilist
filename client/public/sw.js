// Cinilist service worker. Its only job is the "You're offline" page: pages are
// always fetched from the network, and nothing from /api (your movies, your
// account) is ever stored on the device.
const CACHE = 'cinilist-offline-v1'
const OFFLINE = '/offline.html'

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add(new Request(OFFLINE, { cache: 'reload' }))))
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return // everything else: the browser as normal
  event.respondWith(
    fetch(event.request).catch(() => caches.match(OFFLINE))
  )
})
