// sw.js — Modo sin conexión.
// Guarda en la caché SOLO los archivos de la aplicación. Los datos viven en IndexedDB, que este archivo
// nunca toca: actualizar la app no puede borrar rollos, movimientos ni pedidos.
//
// Para publicar una versión nueva: cambia VERSION (cualquier texto nuevo) y sube los archivos.

const VERSION = 'telas-beta-1';
const ARCHIVOS = [
  './', 'index.html', 'estilos.css', 'manifest.webmanifest',
  'app.js', 'nucleo.js', 'estado.js', 'db.js', 'logica.js', 'ui.js', 'inventario.js', 'pedidos.js', 'ajustes.js',
  'operaciones.js', 'etiquetas.js', 'escaner.js', 'exportar.js', 'qr.js', 'demo.js', 'instalar.js',
  'icono-192.png', 'icono-512.png', 'icono-maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS.map((a) => new Request(a, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const claves = await caches.keys();
    await Promise.all(claves.filter((k) => k.startsWith('telas-') && k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => { if (e.data === 'SALTAR_ESPERA') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const guardado = await cache.match(req, { ignoreSearch: true });
    if (guardado) return guardado;
    try {
      return await fetch(req);
    } catch {
      if (req.mode === 'navigate') return (await cache.match('index.html')) || Response.error();
      return Response.error();
    }
  })());
});
