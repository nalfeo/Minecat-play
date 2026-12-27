const assets = {"copper-dawn.webp": "sha256-CaFag19HUDttSJCkVipipvIa4awIaoxpYoQV0PNYIHo=", "index.apple-touch-icon.png": "sha256-WYDikSwyd3T5yZkoutOmOE9d7QHFpzWTkAJHTlXdw8Y=", "index.audio.position.worklet.js": "sha256-vjOYW8cWDWv5ZG8lnNhrJZzWewLMspfuXET4rIQye8g=", "index.audio.worklet.js": "sha256-W0dqnJzmQsDuQlZDbRvDHZw4+GisoPmo4qV8GNLewqM=", "index.html": "sha256-q2dfl8+lwLsKSosiFyNevqrGcaI9uC0607QQkvizVfo=", "index.icon.png": "sha256-l+PyhPVc5pzHUA5InitQwYsK2MaqqLcktMe/uOAMERU=", "index.js": "sha256-M8lMsxdfMzO4Lio75ejob3eYbwqiBCsWMfY2ek5btro=", "index.pck": "sha256-mn42xC0a9wkLmlBoIWtpj92IkMWnglVy0yapegFkFDU=", "index.png": "sha256-sffIj5TKFjhvbY5PbXvNIAIeJJVevpAZU7EMjMD4bvA=", "index.wasm": "sha256-/HRnnjuX92h4lH/NT74SaMv6YYgYKi4zu8P13Jv6V9A=", "manifest.webmanifest": "sha256-hN/WdQm3ImsNXr/zOU+few/hsIZne1YRx5YDmdXlwFU="};
const scope = self.registration.scope;
const prefix = 'minecat:' + scope + ':';
const version = '22bb80eef6b8453f5ced39e82bc9d36992c3e0eb1fb0bb554456da8c786ae7fd';
const current = prefix + version;
const urls = new Map(Object.entries(assets).map(([name, integrity]) =>
  [new URL(name, scope).href, integrity]));

// Download one file at a time to limit peak memory on phones. Integrity
// prevents a partial deployment or an HTML error page from replacing a game.
async function completeCache(launcherOnly = false, port = null) {
  const cache = await caches.open(current);
  const stored = new Set((await cache.keys()).map(request => request.url));
  for (const [url, integrity] of urls) {
    if (stored.has(url)) continue;
    if (launcherOnly && url !== scope + 'index.html' && url !== scope + 'index.js') continue;
    port?.postMessage({ saved: stored.size, total: urls.size });
    const response = await fetch(url + '?offline=' + version, {
      integrity, cache: 'no-store', signal: AbortSignal.timeout(120000)
    });
    if (response.status !== 200) throw new Error('Cannot cache ' + url);
    await cache.put(url, response);
    stored.add(url);
  }
}

// A first visit can recover the launcher even if the large game download
// breaks. An upgrade must finish before replacing a working offline game.
self.addEventListener('install', event => event.waitUntil(completeCache(!self.registration.active)));

// Let existing tabs finish on their own build before retiring its assets.
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (key.startsWith(prefix) && key !== current) await caches.delete(key);
  }
  await self.clients.claim();
})()));

self.addEventListener('message', event => {
  if (event.data !== 'prepare-offline') return;
  event.waitUntil(completeCache(false, event.ports[0]).then(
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
    if (hit) return hit;
    if (event.request.mode !== 'navigate') return fetch(event.request);
    try {
      return await fetch(event.request, { signal: AbortSignal.timeout(15000) });
    } catch {
      return new Response(`<!doctype html><meta name="viewport" content="width=device-width">
        <title>Minecat</title><body style="background:#111f21;color:#ffe8bb;font:18px system-ui;padding:2rem">
        <h1>Minecat</h1><p>This device needs a connection to finish downloading Minecat.
        Reconnect and try again. Keep your website data to preserve your saves.</p>
        <a style="color:inherit" href="./">Try again</a>`, {
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
    }
  })());
});
