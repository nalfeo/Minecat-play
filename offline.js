const assets = {"copper-dawn.webp": "sha256-CaFag19HUDttSJCkVipipvIa4awIaoxpYoQV0PNYIHo=", "index.apple-touch-icon.png": "sha256-WYDikSwyd3T5yZkoutOmOE9d7QHFpzWTkAJHTlXdw8Y=", "index.audio.position.worklet.js": "sha256-vjOYW8cWDWv5ZG8lnNhrJZzWewLMspfuXET4rIQye8g=", "index.audio.worklet.js": "sha256-W0dqnJzmQsDuQlZDbRvDHZw4+GisoPmo4qV8GNLewqM=", "index.html": "sha256-m0ZPiKbO9PS/1UjMfKgGe4s9DU/R846gHQeQ3QolQXA=", "index.icon.png": "sha256-l+PyhPVc5pzHUA5InitQwYsK2MaqqLcktMe/uOAMERU=", "index.js": "sha256-Oq9lRsW3STqQmrpEQDrK262Vj30OeQmDRw+cZlVwTho=", "index.pck": "sha256-DaTfBAKb/9SRV3uvQKtf9dcSwY9LAw4fZ0V6p2l/t7I=", "index.png": "sha256-sffIj5TKFjhvbY5PbXvNIAIeJJVevpAZU7EMjMD4bvA=", "index.wasm": "sha256-/HRnnjuX92h4lH/NT74SaMv6YYgYKi4zu8P13Jv6V9A=", "manifest.webmanifest": "sha256-hN/WdQm3ImsNXr/zOU+few/hsIZne1YRx5YDmdXlwFU="};
const scope = self.registration.scope;
const prefix = 'minecat:' + scope + ':';
const version = '15d183c9174cbcd7323c2daccef6c030cd131ed04f865a453d0085cd8e959cd4';
const current = prefix + version;
const urls = new Map(Object.entries(assets).map(([name, integrity]) =>
  [new URL(name, scope).href, integrity]));

// Download one file at a time to limit peak memory on phones. Integrity
// prevents a partial deployment or an HTML error page from replacing a game.
async function completeCache(launcherOnly = false, port = null) {
  const cache = await caches.open(current);
  const stored = new Set((await cache.keys()).map(request => request.url).filter(url => urls.has(url)));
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
self.addEventListener('install', event => event.waitUntil((async () => {
  const upgrade = !!self.registration.active;
  const clients = upgrade ? await self.clients.matchAll({ type: 'window', includeUncontrolled: true }) : [];
  const progress = {
    postMessage(data) {
      for (const client of clients) {
        if (client.url.startsWith(scope)) client.postMessage({ type: 'offline-upgrade', ...data });
      }
    }
  };
  try {
    await completeCache(!upgrade, progress);
  } catch (error) {
    progress.postMessage({ failed: true });
    throw error;
  }
  if (upgrade) {
    // The browser can dispatch controllerchange before activation finishes.
    await pinOpenGames();
    await self.skipWaiting();
  }
})()));

// A new navigation gets the latest complete build. Keep existing documents
// on their original pack, even across a browser restart of the worker.
const clientsKey = scope + '__minecat_clients__';
let pins;
async function readPins(cacheName) {
  const response = await caches.match(clientsKey, { cacheName });
  return response ? response.json() : {};
}

async function pinOpenGames() {
  const older = (await caches.keys()).filter(key => key.startsWith(prefix) && key !== current);
  const windows = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
    .filter(client => client.url.startsWith(scope));
  const nextPins = {};
  if (windows.length) {
    // Interrupted installs may have left partial caches. Only an activated
    // worker writes a client map. Pre-updater releases have no map.
    let previous;
    for (const key of older.slice().reverse()) {
      if (await caches.match(clientsKey, { cacheName: key })) { previous = key; break; }
      if (!previous && await caches.match(scope + 'index.pck', { cacheName: key })) previous = key;
    }
    if (previous) {
      const prior = await readPins(previous);
      for (const client of windows) nextPins[client.id] = prior[client.id] || previous;
    }
  }
  pins = nextPins;
  const cache = await caches.open(current);
  await cache.put(clientsKey, new Response(JSON.stringify(pins)));
  return older;
}

self.addEventListener('activate', event => event.waitUntil((async () => {
  // Include documents opened during the final phase of installation.
  const older = await pinOpenGames();
  const retained = new Set(Object.values(pins));
  for (const key of older) if (!retained.has(key)) await caches.delete(key);
  await self.clients.claim();
})()));

// Release the previous pack after the last pinned game closes. Only
// consider caches this worker pinned, never a concurrent download.
async function releaseUnused() {
  pins ??= await readPins(current);
  const candidates = new Set(Object.values(pins));
  if (!candidates.size) return;
  for (const client of await self.clients.matchAll({ type: 'window' })) {
    candidates.delete(pins[client.id]);
  }
  for (const key of candidates) if (key !== current) await caches.delete(key);
}

self.addEventListener('message', event => {
  if (event.data !== 'prepare-offline') return;
  event.waitUntil(releaseUnused().catch(() => {}));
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
    let cacheName = current;
    if (event.clientId && event.request.mode !== 'navigate') {
      pins ??= await readPins(current);
      cacheName = pins[event.clientId] || current;
    }
    const hit = await caches.match(key, { cacheName, ignoreVary: true }).catch(() => null);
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
