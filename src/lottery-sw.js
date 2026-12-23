/* global files */
files.push('lottery-example.csv')
const cacheName = 'dasheng-lottery-' + files.join(',')
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(['/index.html', ...files])))
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('dasheng-lottery-') && key !== cacheName)
            .map((key) => caches.delete(key)),
        ),
      ),
  )
})
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return
  if (url.pathname !== '/lottery' && !files.includes(url.pathname.slice(1))) return
  const key = url.pathname === '/lottery' ? '/index.html' : url.pathname
  event.respondWith(
    caches.open(cacheName).then(async (cache) => (await cache.match(key)) || fetch(event.request)),
  )
})
