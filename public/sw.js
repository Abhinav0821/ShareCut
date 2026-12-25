// Receives files from the phone's share menu. It does nothing else: the app itself is never cached here.
const SHELF = 'shared'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method === 'POST' && url.origin === location.origin && url.pathname === '/share-target') e.respondWith(receive(e.request))
})

// The file waits on this device until the page opens, which takes it off the shelf at once.
async function receive(request) {
  try {
    const form = await request.formData()
    await caches.delete(SHELF)
    const shelf = await caches.open(SHELF)
    const files = form.getAll('file').filter((f) => typeof f !== 'string' && f.size)
    if (files.length > 10) return Response.redirect('/?shared=too-many', 303)
    await Promise.all(files.map((f, i) => shelf.put(`/shared/${i}`, new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream' } }))))
    const text = [form.get('title'), form.get('text'), form.get('url')].filter((t) => typeof t === 'string' && t.trim()).join('\n')
    if (!files.length && text) await shelf.put('/shared/0', new Response(text, { headers: { 'content-type': 'text/plain' } }))
    return Response.redirect('/?shared=1', 303)
  } catch { return Response.redirect('/?shared=failed', 303) }
}
