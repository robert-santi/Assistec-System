// Service worker do App Assistec System: cacheia só o "shell" da página
// (HTML, manifesto e ícones) para o app instalado abrir rápido e
// funcionar como PWA. Resposta da API NUNCA é cacheada: qualquer
// requisição para fora desta origem (Supabase) passa direto para a rede.
var CACHE = "assistec-app-v7";
var SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./logo.png",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png",
  "./icon-maskable-192.png",
  "./icon-maskable-512.png"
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

// Push (Fase D): aviso com o app fechado quando o servidor VAPID está
// configurado. Payload JSON {title, body, url} vindo da Edge Function.
self.addEventListener("push", function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  var title = data.title || "Assistec System";
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || "Novidade na sua loja.",
    icon: "icon-192.png",
    badge: "icon-192.png",
    data: { url: data.url || "./index.html" }
  }));
});
self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var url = (event.notification.data && event.notification.data.url) || "./index.html";
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true })
    .then(function (list) {
      for (var i = 0; i < list.length; i++) {
        if ("focus" in list[i]) return list[i].focus();
      }
      return clients.openWindow(url);
    }));
});
