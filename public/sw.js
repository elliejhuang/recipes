// Keeps the last copy of pages she opened, so a recipe survives the kitchen wifi dropping.
// The network wins when it answers; the copy is only used when it fails or hangs.
const PAGES = "pages-1";
const ASSETS = "assets-1";
const SLOW_MS = 8000;
// Pages now showing a saved copy because the network was too slow, so they can say so.
const slowPages = new Set();
const MAX_PAGES = 30;
const MAX_ASSETS = 200;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name !== PAGES && name !== ASSETS) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

async function keep(name, max, request, response) {
  const cache = await caches.open(name);
  // All of it has to be here first: wifi dropping halfway must not cost her the copy she has.
  await response.clone().arrayBuffer();
  await cache.delete(request);
  await cache.put(request, response);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => cache.delete(k)));
}

// A redirect here means the passcode screen, which must never stand in for a page.
const good = (r) => r.ok && !r.redirected && r.type === "basic";

self.addEventListener("fetch", (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    const fresh = fetch(request);
    e.waitUntil(
      fresh
        .then((r) => {
          if (good(r) && url.pathname !== "/unlock") return keep(PAGES, MAX_PAGES, url.href, r.clone());
          // Sent to the passcode screen: this device is locked out, so it keeps no copies either.
          if (r.type === "opaqueredirect") return caches.delete(PAGES);
        })
        .catch(() => {}),
    );
    e.respondWith(
      (async () => {
        const copy = await caches.match(url.href, { cacheName: PAGES, ignoreSearch: url.pathname.startsWith("/cook/") });
        if (!copy) return fresh;
        // Wifi that is connected but dead never fails, it just hangs.
        const first = await Promise.race([fresh.catch(() => copy), new Promise((ok) => setTimeout(() => ok(null), SLOW_MS))]);
        if (first) return first;
        slowPages.add(e.resultingClientId);
        return copy;
      })(),
    );
    return;
  }
  // Built files never change under the same name; photos stay until newer ones push them out.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/_next/image")) {
    e.respondWith(
      caches.match(request, { cacheName: ASSETS }).then(
        (hit) =>
          hit ??
          fetch(request).then((r) => {
            if (good(r)) e.waitUntil(keep(ASSETS, MAX_ASSETS, request, r.clone()));
            return r;
          }),
      ),
    );
  }
});

// Moving between screens inside the app never loads the full page, so the app asks for a copy of the one she's on.
self.addEventListener("message", (e) => {
  if (e.data?.slow) {
    if (slowPages.delete(e.source?.id)) e.source.postMessage({ slow: true });
    return;
  }
  const url = e.data?.keep;
  if (typeof url !== "string" || new URL(url).origin !== location.origin) return;
  e.waitUntil(
    fetch(url, { credentials: "same-origin" })
      .then((r) => (good(r) ? keep(PAGES, MAX_PAGES, url, r) : undefined))
      .catch(() => {}),
  );
});
