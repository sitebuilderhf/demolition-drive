// The physics runs on shared memory, which browsers allow only on pages sent with two special headers. Hosts like GitHub Pages cannot send
// them, so this service worker adds them to the game's own files. Where the server already sends the headers it is never registered.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const r = e.request; if (new URL(r.url).origin !== self.location.origin || (r.cache === 'only-if-cached' && r.mode !== 'same-origin')) return;
  e.respondWith(fetch(r).then((a) => { if (!a.status) return a; const h = new Headers(a.headers); h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'require-corp'); h.set('Cross-Origin-Resource-Policy', 'same-origin'); return new Response([204, 304].includes(a.status) ? null : a.body, { status: a.status, statusText: a.statusText, headers: h }); }));
});
