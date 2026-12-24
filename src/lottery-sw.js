/* global files */
files.push('lottery-example.csv')
const page = '/lottery'
const cacheName = 'dasheng-lottery-v2-' + files.join(',')
self.addEventListener('install', (event) => {
  // Cloudflare 會將 /index.html 轉址，導覽請求無法使用帶轉址紀錄的快取。
  const entry = new Request(new URL(page, self.location.origin), {
    redirect: 'error',
    cache: 'reload',
  })
  event.waitUntil(
    caches.open(cacheName)
      .then((cache) => cache.addAll([entry, ...files]))
      .then(() => self.skipWaiting()),
  )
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
      )
      .then(() => self.clients.claim()),
  )
})
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return
  if (url.pathname !== page && !files.includes(url.pathname.slice(1))) return
  event.respondWith(
    caches.open(cacheName).then(async (cache) => (await cache.match(url.pathname)) || fetch(event.request)),
  )
})
