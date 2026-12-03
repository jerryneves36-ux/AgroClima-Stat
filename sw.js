// ==========================================================================
// AgroClima Stat — Service Worker Offline-First (GitHub Pages /AgroClima-Stat/)
// Prefixo exclusivo de cache para isolamento seguro em *.github.io
// ==========================================================================

const CACHE_PREFIX = "agroclima-stat-";
const SHELL_CACHE = `${CACHE_PREFIX}shell-v1`;
const ALLOW_LIST = [SHELL_CACHE];

// Ativos críticos same-origin necessários para abrir 100% offline
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./assets/tailwind.min.css",
  "./script.js",
  "./vendor/chart.umd.min.js",
  "./manifest.webmanifest"
];

// Ativos complementares (ícones) cacheados com tolerância a falhas individuais
const OPTIONAL_ASSETS = [
  "./favicon.ico",
  "./icons/favicon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-192.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      await cache.addAll(CORE_ASSETS);
      await Promise.allSettled(
        OPTIONAL_ASSETS.map((url) =>
          cache.add(url).catch((err) => {
            console.warn("[SW] Falha ao pré-cachear ativo opcional:", url, err);
          })
        )
      );
    })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            // Remove apenas caches antigos deste projeto (preserva outros apps em *.github.io)
            if (key.startsWith(CACHE_PREFIX) && !ALLOW_LIST.includes(key)) {
              return caches.delete(key);
            }
            return Promise.resolve();
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Deixa requisições da API Open-Meteo passarem direto para o script.js
  // (onde timeout contra lie-fi e fallback estruturado com data/hora via IndexedDB atuam)
  if (
    url.hostname.endsWith("open-meteo.com") ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  // Navegação HTML: Cache-First com fallback para index.html (abertura instantânea offline)
  if (request.mode === "navigate") {
    event.respondWith(
      caches.match("./index.html").then((cached) => {
        if (cached) return cached;
        return fetch(request).catch(() => caches.match("./"));
      })
    );
    return;
  }

  // Arquivos estáticos locais (CSS, JS, Chart.js, ícones, manifest): Cache-First
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      if (cachedResponse) return cachedResponse;

      return fetch(request).then((networkResponse) => {
        if (networkResponse && networkResponse.ok && networkResponse.type === "basic") {
          const clone = networkResponse.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put(request, clone));
        }
        return networkResponse;
      });
    })
  );
});
