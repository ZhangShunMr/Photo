// Only cache the files produced by our build, never blob URLs or other pages on the host.
const cacheName = 'daily-' + self.registration.scope + '-__REVISION__'
const assets = new Set(self.__FILES__.map((path) => new URL(path, self.registration.scope).href))
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      const core = [...assets].filter((url) => !url.includes('/vision/'))
      await cache.addAll(core.map((url) => new Request(url, { cache: 'reload' })))
    })(),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('daily-' + self.registration.scope + '-') && name !== cacheName)
          await caches.delete(name)
      }
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = req.url === self.registration.scope ? new URL('index.html', req.url).href : req.url
  if (req.method !== 'GET' || !assets.has(url)) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName)
      const hit = await cache.match(url)
      if (hit) return hit
      const response = await fetch(req)
      if (response.ok && !response.redirected) {
        await cache.put(url, response.clone()).catch(() => {})
      }
      return response
    })(),
  )
})
