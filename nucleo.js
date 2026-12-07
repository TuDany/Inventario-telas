// nucleo.js — Enrutador por "#", barra superior y menú inferior.
// Cada pantalla es una función que devuelve { titulo, atras, acciones, html, despues }.

import { $, esc, ico } from './ui.js';
import { recargar } from './estado.js';

const rutas = [];
let ficha = 0;

/** Registra una pantalla. patron: '/rollo/:codigo'. tab: pestaña del menú que queda marcada. */
export function ruta(patron, tab, fn) {
  const claves = [];
  const re = new RegExp('^' + patron.replace(/:[a-zA-Z]+/g, (m) => { claves.push(m.slice(1)); return '([^/]+)'; }) + '/?$');
  rutas.push({ re, claves, tab, fn });
  rutas.sort((a, b) => a.claves.length - b.claves.length);   // lo escrito completo gana sobre lo variable
}

export const irA = (hash) => { if (location.hash === hash) pintar(); else location.hash = hash; };

const TABS = [
  ['inicio', '#/', 'Inicio', 'inicio'],
  ['inventario', '#/inventario', 'Inventario', 'rollo'],
  ['escanear', '#/escanear', 'Escanear', 'qr'],
  ['pedidos', '#/pedidos', 'Pedidos', 'pedidos'],
  ['mas', '#/mas', 'Menú', 'menu'],
];

export function construirNav() {
  $('#nav').innerHTML = TABS.map(([id, href, txt, ic]) => `<a href="${href}" data-tab="${id}" class="${id === 'escanear' ? 'tab-central' : ''}">${ico(ic)}<span>${txt}</span></a>`).join('');
}

function vistaError(e) {
  return {
    titulo: 'Algo salió mal',
    atras: '#/',
    html: `<div class="vacio"><p><strong>No se pudo mostrar esta pantalla.</strong></p><p>${esc(e?.message || e)}</p><p>Tus datos no se modificaron. Vuelve al inicio e intenta de nuevo.</p><a class="btn" href="#/">Ir al inicio</a></div>`,
  };
}

export async function pintar(op = {}) {
  const mi = ++ficha;
  const crudo = (location.hash || '#/').slice(1) || '/';
  const [camino, consulta = ''] = crudo.split('?');
  const q = new URLSearchParams(consulta);
  let encontrada = null, args = {};
  for (const r of rutas) {
    const m = r.re.exec(camino);
    if (m) {
      encontrada = r;
      r.claves.forEach((k, i) => { try { args[k] = decodeURIComponent(m[i + 1]); } catch { args[k] = m[i + 1]; } });
      break;
    }
  }
  if (!encontrada) { location.replace('#/'); return; }
  let vista;
  try { vista = await encontrada.fn(args, q); } catch (e) { console.error(e); vista = vistaError(e); }
  if (mi !== ficha || !vista) return;

  limpiarAntesDePintar();
  document.title = `${vista.titulo} — Telas`;
  $('#barra').innerHTML = `${vista.atras ? `<a class="barra-atras" href="${vista.atras === true ? 'javascript:history.back()' : vista.atras}" aria-label="Volver">${ico('volver')}</a>` : ''}<h1>${esc(vista.titulo)}</h1><div class="barra-acc">${vista.acciones || ''}</div>`;
  // Se reemplaza el contenedor completo en cada pantalla: así desaparecen todos los oyentes de clic
  // de la pantalla anterior (si no, cada visita sumaba otro y un toque repetía la acción varias veces).
  const viejo = $('#vista');
  const contenedor = viejo.cloneNode(false);
  contenedor.innerHTML = vista.html;
  viejo.replaceWith(contenedor);
  for (const a of document.querySelectorAll('#nav a')) {
    const activa = a.dataset.tab === encontrada.tab;
    a.classList.toggle('activa', activa);
    if (activa) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  document.body.dataset.pantalla = encontrada.tab || '';
  if (op.conservarScroll !== undefined) window.scrollTo(0, op.conservarScroll); else window.scrollTo(0, 0);
  vista.despues?.(contenedor);
}

const limpiadores = [];
/** Registra una función que se ejecuta al salir de la pantalla (p. ej., apagar la cámara). */
export function alSalir(fn) { limpiadores.push(fn); }
function limpiarAntesDePintar() { while (limpiadores.length) { try { limpiadores.pop()(); } catch { /* ya liberado */ } } }

/** Vuelve a leer la base de datos y repinta la pantalla actual sin saltar de lugar. */
export async function refrescar() {
  const y = window.scrollY;
  await recargar();
  await pintar({ conservarScroll: y });
}

export function iniciarRouter() {
  construirNav();
  // En cada cambio de pantalla se vuelve a leer la base de datos: la verdad siempre está en IndexedDB,
  // así una ficha nunca muestra metros viejos aunque otra pestaña o la app instalada hayan hecho cambios.
  // (No se repinta al volver de la cámara u otra app, para no perder un formulario a medias.)
  window.addEventListener('hashchange', async () => {
    for (const m of document.querySelectorAll('.modal-fondo')) m.querySelector('[data-x=cancelar], [data-x=aceptar]')?.click();
    try { await recargar(); } catch (e) { console.error(e); }
    pintar();
  });
  return pintar();
}
