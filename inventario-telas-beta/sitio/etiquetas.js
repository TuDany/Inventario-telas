// etiquetas.js — Etiquetas con QR: vista previa, impresión y descarga en PNG.
// El QR contiene solo un enlace con el CÓDIGO del rollo, no sus datos: si cambian los metros o la ubicación
// no hay que imprimir otra etiqueta.

import { qrSvg, dibujarQREnCanvas } from './qr.js';
import { esc } from './ui.js';

export const FORMATOS = {
  '50x30': { w: 50, h: 30, nombre: '50 × 30 mm (recomendada)' },
  '60x40': { w: 60, h: 40, nombre: '60 × 40 mm' },
  '40x40': { w: 40, h: 40, nombre: '40 × 40 mm' },
  a4: { w: 60, h: 34, hoja: true, nombre: 'Hoja A4 (varias etiquetas de 60 × 34 mm)' },
};

/** Dirección base de la app que se escribe dentro del QR. */
export function baseUrl(config = {}) {
  let b = String(config.urlBase || '').trim();
  if (!b) b = location.origin + location.pathname.replace(/index\.html$/, '');
  return b.replace(/#.*$/, '').replace(/\/?$/, '/');
}
export const urlRollo = (codigo, config) => `${baseUrl(config)}#/rollo/${encodeURIComponent(codigo)}`;

const texto = (r) => ({
  cod: r.codigo,
  nombre: r.nombre,
  color: [r.color, r.tono].filter(Boolean).join(', '),
  ancho: r.anchoCm ? `${r.anchoCm} cm` : '',
});

export function etiquetaHtml(r, config, f) {
  const horizontal = f.w >= f.h * 1.4;
  const lado = horizontal ? f.h - 3 : f.w - 6;
  const t = texto(r);
  return `<div class="etq ${horizontal ? 'etq-h' : 'etq-v'}" style="width:${f.w}mm;height:${f.h}mm"><div class="etq-qr" style="width:${lado}mm;height:${lado}mm">${qrSvg(urlRollo(r.codigo, config), { margen: 1 })}</div><div class="etq-txt"><b class="etq-cod">${esc(t.cod)}</b><span class="etq-nom">${esc(t.nombre)}</span><span>${esc(t.color)}</span><span>${esc(t.ancho)}</span></div></div>`;
}

export function imprimirEtiquetas(rollos, config, formatoId) {
  const f = FORMATOS[formatoId] || FORMATOS['50x30'];
  const zona = document.getElementById('zona-impresion');
  const etiquetas = rollos.map((r) => etiquetaHtml(r, config, f)).join('');
  zona.innerHTML = f.hoja ? `<div class="hoja-a4">${etiquetas}</div>` : etiquetas;
  let st = document.getElementById('estilo-impresion');
  if (!st) { st = document.createElement('style'); st.id = 'estilo-impresion'; document.head.appendChild(st); }
  st.textContent = f.hoja ? '@page{size:A4;margin:10mm}' : `@page{size:${f.w}mm ${f.h}mm;margin:0}`;
  document.body.classList.add('imprimiendo');
  const limpiar = () => { document.body.classList.remove('imprimiendo'); zona.innerHTML = ''; window.removeEventListener('afterprint', limpiar); };
  window.addEventListener('afterprint', limpiar);
  setTimeout(() => window.print(), 80);
}

function recortar(ctx, s, ancho) {
  if (ctx.measureText(s).width <= ancho) return s;
  while (s.length > 1 && ctx.measureText(s + '…').width > ancho) s = s.slice(0, -1);
  return s + '…';
}

/** Dibuja la etiqueta a ~203 puntos por pulgada (8 px por mm) y la devuelve como PNG. */
export function etiquetaPNG(r, config, f) {
  const px = 8;
  const W = f.w * px, H = f.h * px;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  const horizontal = f.w >= f.h * 1.4;
  const pt = (n) => Math.round(n * px * 0.3528);
  const t = texto(r);
  const url = urlRollo(r.codigo, config);
  ctx.fillStyle = '#000'; ctx.textBaseline = 'top';
  if (horizontal) {
    const lado = H - 3 * px;
    dibujarQREnCanvas(ctx, url, Math.round(1.5 * px), Math.round(1.5 * px), lado, { margen: 1 });
    const x = lado + 3 * px, ancho = W - x - 2 * px;
    let y = 3 * px;
    ctx.font = `bold ${pt(11)}px sans-serif`; ctx.fillText(recortar(ctx, t.cod, ancho), x, y); y += pt(11) * 1.35;
    ctx.font = `${pt(8)}px sans-serif`;
    for (const linea of [t.nombre, t.color, t.ancho]) { if (linea) { ctx.fillText(recortar(ctx, linea, ancho), x, y); y += pt(8) * 1.35; } }
  } else {
    const lado = W - 6 * px;
    dibujarQREnCanvas(ctx, url, 3 * px, Math.round(1.5 * px), lado, { margen: 1 });
    let y = lado + 2.5 * px;
    ctx.textAlign = 'center';
    ctx.font = `bold ${pt(9)}px sans-serif`; ctx.fillText(recortar(ctx, t.cod, W - 2 * px), W / 2, y); y += pt(9) * 1.3;
    ctx.font = `${pt(7)}px sans-serif`;
    for (const linea of [t.nombre, t.color]) { if (linea && y < H - pt(7)) { ctx.fillText(recortar(ctx, linea, W - 2 * px), W / 2, y); y += pt(7) * 1.3; } }
  }
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo crear la imagen.'))), 'image/png'));
}
