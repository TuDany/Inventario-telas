// app.js — Arranque: abre la base de datos, carga los datos, registra las pantallas y el modo sin conexión.

import { abrirDB } from './db.js';
import { recargar } from './estado.js';
import { iniciarRouter } from './nucleo.js';
import { esc } from './ui.js';
import './inicio.js';
import './inventario.js';
import './pedido-form.js';
import './pedidos.js';
import './trazos.js';
import './muestras.js';
import './editor.js';
import './composicion.js';
import './respaldo.js';
import './ajustes.js';
import './instalar.js';

function pantallaFalla(e) {
  document.getElementById('barra').innerHTML = '<h1>No se pudo abrir</h1>';
  document.getElementById('vista').innerHTML = `<div class="panel vacio"><p><strong>No se pudo abrir el almacenamiento de datos.</strong></p><p>${esc(e?.message || e)}</p><p>Si estás en una ventana de incógnito, ábrela en una ventana normal de Chrome: en incógnito los datos se borran al cerrar.</p><button class="btn" onclick="location.reload()">Reintentar</button></div>`;
}

function avisarActualizacion(reg) {
  const b = document.getElementById('banner-actualizar');
  b.hidden = false;
  b.innerHTML = '<span>Hay una versión nueva de la app. Tus datos no se tocan.</span><button type="button">Actualizar</button>';
  b.querySelector('button').addEventListener('click', () => reg.waiting?.postMessage('SALTAR_ESPERA'));
}

function registrarSW() {
  if (!('serviceWorker' in navigator)) return;
  // Solo se recarga al cambiar de versión (cuando ya había una instalada). En la primera visita el
  // service worker toma el control sin recargar, para no interrumpir lo que se esté escribiendo.
  const habiaControlador = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    if (reg.waiting && navigator.serviceWorker.controller) avisarActualizacion(reg);
    reg.addEventListener('updatefound', () => {
      const nuevo = reg.installing;
      nuevo?.addEventListener('statechange', () => { if (nuevo.state === 'installed' && navigator.serviceWorker.controller) avisarActualizacion(reg); });
    });
  }).catch((e) => console.warn('Sin modo sin conexión:', e));
  let recargando = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!habiaControlador || recargando) return; recargando = true; location.reload(); });
}

(async () => {
  try {
    await abrirDB();
    await recargar();
  } catch (e) {
    console.error(e);
    pantallaFalla(e);
    return;
  }
  await iniciarRouter();
  registrarSW();
})();
