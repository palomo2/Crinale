// Service worker di Crinale: rende il gioco giocabile OFFLINE una volta installata la PWA.
// Non serve per installare (Chrome non lo richiede più dalla 108/112): serve perché,
// senza, l'app installata senza rete mostra la pagina d'errore generica.
//
// Strategia: network-first per tutto. Online si scarica sempre la versione fresca
// (niente index.html nuovo con script vecchi); la cache è il ripiego quando la rete
// manca, e viene aggiornata a ogni risposta valida. La shell (html/css/manifest/script)
// è precaricata in install, così il bootstrap funziona anche alla prima run offline;
// le immagini non precaricate cadono sul fallback procedurale di SPRITES.load.
//
// Da file:// questo file non viene mai registrato: la guardia sta in index.html
// (registro solo su https/localhost, dove serviceWorker è disponibile davvero).
const CACHE = 'crinale-v1';
const SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  // gli script in ordine classico, come in index.html
  './js/utils.js',
  './js/engine_loops.js',
  './js/audio.js',
  './js/terrain.js',
  './js/particles.js',
  './js/sprites.js',
  './js/vehicles.js',
  './js/game.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== location.origin) return;   // solo same-origin
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      // offline: cache; se manca, Response.error() (niente TypeError da respondWith)
      // e il gioco ripiega sul disegno procedurale
      .catch(() => caches.match(req).then((hit) => hit || Response.error()))
  );
});
