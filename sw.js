// Offline support. The shell files (index.html, license.js, drive.js, settings) are fetched fresh when online,
// so updates are seen, with the saved copy used offline. Vendor files never change, so they are served from the cache.
// The app's own code is not here: it comes from Firebase only to licensed users and is kept by the shell (IndexedDB).
const CACHE = 'kitchen-app-v3';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'drive.js', 'google-config.js', 'firebase-config.js', 'license.js', 'terms.html',
  'icons/icon-192.png', 'icons/icon-512.png', 'vendor/firebase.js',
  'vendor/three/build/three.module.js', 'vendor/three/examples/jsm/controls/OrbitControls.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;   // Google sign-in and Drive go straight to the network
  const fixed = url.pathname.includes('/vendor/') || url.pathname.includes('/icons/');
  if (!fixed) {
    // network first, cache as fallback
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true })));
  } else {
    // cache first: vendor files never change
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    })));
  }
});
