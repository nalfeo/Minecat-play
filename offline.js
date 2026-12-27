const assets = {"copper-dawn.webp": "sha256-CaFag19HUDttSJCkVipipvIa4awIaoxpYoQV0PNYIHo=", "index.apple-touch-icon.png": "sha256-WYDikSwyd3T5yZkoutOmOE9d7QHFpzWTkAJHTlXdw8Y=", "index.audio.position.worklet.js": "sha256-vjOYW8cWDWv5ZG8lnNhrJZzWewLMspfuXET4rIQye8g=", "index.audio.worklet.js": "sha256-W0dqnJzmQsDuQlZDbRvDHZw4+GisoPmo4qV8GNLewqM=", "index.html": "sha256-xH3EdVxk+YRyte7KbOGC7JfiG8sCzdbosioiUzA/E/E=", "index.icon.png": "sha256-l+PyhPVc5pzHUA5InitQwYsK2MaqqLcktMe/uOAMERU=", "index.js": "sha256-M8lMsxdfMzO4Lio75ejob3eYbwqiBCsWMfY2ek5btro=", "index.pck": "sha256-Z+QshwWdu8/nb4y4zhffVNdEDG1RDg6yqXGUBsE6HkY=", "index.png": "sha256-sffIj5TKFjhvbY5PbXvNIAIeJJVevpAZU7EMjMD4bvA=", "index.wasm": "sha256-/HRnnjuX92h4lH/NT74SaMv6YYgYKi4zu8P13Jv6V9A=", "manifest.webmanifest": "sha256-hN/WdQm3ImsNXr/zOU+few/hsIZne1YRx5YDmdXlwFU="};
const scope = self.registration.scope;
const prefix = 'minecat:' + scope + ':';
const version = '0e15b69eefb0968411f3f58b7854c23bb5c9758f663e13d89937db17e2ccdae9';
const current = prefix + version;
const urls = new Map(Object.entries(assets).map(([name, integrity]) =>
  [new URL(name, scope).href, integrity]));

// Download one file at a time to limit peak memory on phones. Integrity
// prevents a partial deployment or an HTML error page from replacing a game.
async function completeCache() {
  const cache = await caches.open(current);
  const stored = new Set((await cache.keys()).map(request => request.url));
  for (const [url, integrity] of urls) {
    if (stored.has(url)) continue;
    const response = await fetch(url + '?offline=' + version, { integrity, cache: 'no-store' });
    if (response.status !== 200) throw new Error('Cannot cache ' + url);
    await cache.put(url, response);
  }
}

self.addEventListener('install', event => event.waitUntil(completeCache()));

// Let existing tabs finish on their own build before retiring its assets.
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (key.startsWith(prefix) && key !== current) await caches.delete(key);
  }
  await self.clients.claim();
})()));

self.addEventListener('message', event => {
  if (event.data !== 'prepare-offline') return;
  event.waitUntil(completeCache().then(
    () => event.ports[0].postMessage(true),
    () => event.ports[0].postMessage(false)
  ));
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  url.hash = '';
  const key = url.href === scope ? scope + 'index.html' : url.href;
  if (!urls.has(key)) return;
  event.respondWith((async () => {
    const hit = await caches.match(key, { cacheName: current, ignoreVary: true }).catch(() => null);
    return hit || fetch(event.request);
  })());
});
