// sw.js — Modo sin conexión.
// Guarda en la caché SOLO los archivos de la aplicación. Los datos viven en IndexedDB, que este archivo
// nunca toca: actualizar la app no puede borrar rollos, movimientos ni pedidos.
//
// Para publicar una versión nueva: cambia VERSION (cualquier texto nuevo) y sube los archivos.

const VERSION = 'telas-beta-2';
// El motor de lectura de fotos (OCR) se guarda aparte: no depende de VERSION y no se borra al actualizar.
const CACHE_OCR = 'ocr-motor-1';
const HOSTS_OCR = ['cdn.jsdelivr.net', 'tessdata.projectnaptha.com'];
const ARCHIVOS = [
  './', 'index.html', 'estilos.css', 'manifest.webmanifest',
  'app.js', 'nucleo.js', 'estado.js', 'db.js', 'logica.js', 'ui.js',
  'inicio.js', 'inventario.js', 'pedido-form.js', 'pedidos.js', 'trazos.js', 'corte.js', 'muestras.js', 'editor.js', 'composicion.js',
  'respaldo.js', 'ajustes.js', 'operaciones.js', 'etiquetas.js', 'escaner.js', 'exportar.js', 'qr.js', 'demo.js', 'instalar.js',
  'hoja.js', 'imagen.js', 'ocr.js',
  'icono-192.png', 'icono-512.png', 'icono-maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS.map((a) => new Request(a, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const claves = await caches.keys();
    await Promise.all(claves.filter((k) => k.startsWith('telas-') && k !== VERSION)   /* «ocr-motor-» no empieza con «telas-»: se conserva */
      .map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => { if (e.data === 'SALTAR_ESPERA') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) {
    // Solo el motor de lectura de fotos: primero internet y, si no hay, lo guardado de la vez anterior.
    if (!HOSTS_OCR.includes(url.hostname)) return;
    e.respondWith((async () => {
      const cache = await caches.open(CACHE_OCR);
      try {
        const res = await fetch(req);
        if (res.ok || res.type === 'opaque') cache.put(req, res.clone()).catch(() => {});
        return res;
      } catch (err) {
        const guardado = await cache.match(req);
        if (guardado) return guardado;
        throw err;
      }
    })());
    return;
  }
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
