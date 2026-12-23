// Service worker do Painel do administrador: cacheia só o "shell" da página
// (HTML, manifesto e ícones) para o app instalado abrir rápido e
// funcionar como PWA. Resposta da API NUNCA é cacheada: qualquer
// requisição para fora desta origem (Supabase) passa direto para a rede.
var CACHE = "assistec-owner-panel-v3";
var SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./logo.png",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) { return cache.addAll(SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE ? null : caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  var url = new URL(req.url);

  // Só GET da própria origem entra no cache. API (outra origem) e
  // qualquer POST vão direto para a rede, sem cache.
  if (req.method !== "GET" || url.origin !== self.location.origin) return;

  // Navegação: rede primeiro (pega versão nova da página), cache como
  // reserva offline.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (cache) { cache.put("./index.html", copy); });
        return res;
      }).catch(function () {
        return caches.match("./index.html");
      })
    );
    return;
  }

  // Arquivos do shell: cache primeiro, rede como reserva.
  event.respondWith(
    caches.match(req).then(function (cached) {
      return cached || fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
        return res;
      });
    })
  );
});
