// etiquetas.js — Etiquetas con QR: vista previa, impresión y descarga en PNG.
// El QR contiene solo un enlace con el CÓDIGO del rollo (o el identificador estable del pedido), no sus datos:
// si el registro cambia no hay que imprimir otra etiqueta.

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
/** El QR del pedido lleva un identificador aleatorio que nunca cambia. */
export const urlPedido = (uid, config) => `${baseUrl(config)}#/p/${uid}`;

const esPedido = (r) => !!r.folio && !!r.uid;
const texto = (r) => (esPedido(r)
  ? { cod: r.folio, nombre: r.modelo || '', color: r.patron ? `Patrón ${r.patron}` : '', ancho: r.esDemo ? 'PRUEBA' : '', url: (c) => urlPedido(r.uid, c) }
  : { cod: r.codigo, nombre: r.nombre, color: [r.color, r.tono].filter(Boolean).join(', '), ancho: r.anchoCm ? `${r.anchoCm} cm` : '', url: (c) => urlRollo(r.codigo, c) });

export function etiquetaHtml(r, config, f) {
  const horizontal = f.w >= f.h * 1.4;
  const lado = horizontal ? f.h - 3 : f.w - 6;
  const t = texto(r);
  return `<div class="etq ${horizontal ? 'etq-h' : 'etq-v'}${esPedido(r) ? ' etq-pedido' : ''}" style="width:${f.w}mm;height:${f.h}mm"><div class="etq-qr" style="width:${lado}mm;height:${lado}mm">${qrSvg(t.url(config), { margen: 1 })}</div><div class="etq-txt"><b class="etq-cod">${esc(t.cod)}</b><span class="etq-nom">${esc(t.nombre)}</span><span>${esc(t.color)}</span><span>${esc(t.ancho)}</span></div></div>`;
}

/** Imprime lo que se le dé usando la zona de impresión; paginaCss define el papel. */
export function imprimirHtml(html, paginaCss) {
  const zona = document.getElementById('zona-impresion');
  zona.innerHTML = html;
  let st = document.getElementById('estilo-impresion');
  if (!st) { st = document.createElement('style'); st.id = 'estilo-impresion'; document.head.appendChild(st); }
  st.textContent = paginaCss;
  document.body.classList.add('imprimiendo');
  const limpiar = () => { document.body.classList.remove('imprimiendo'); zona.innerHTML = ''; window.removeEventListener('afterprint', limpiar); window.removeEventListener('hashchange', limpiar); };
  window.addEventListener('afterprint', limpiar);
  window.addEventListener('hashchange', limpiar);
  // las imágenes deben estar cargadas antes de abrir el diálogo de impresión
  const imgs = [...zona.querySelectorAll('img')].map((i) => (i.decode ? i.decode().catch(() => {}) : null));
  return Promise.all(imgs).then(() => new Promise((res) => setTimeout(() => { window.print(); res(); }, 80)));
}

export function imprimirEtiquetas(rollos, config, formatoId) {
  const f = FORMATOS[formatoId] || FORMATOS['50x30'];
  const etiquetas = rollos.map((r) => etiquetaHtml(r, config, f)).join('');
  return imprimirHtml(f.hoja ? `<div class="hoja-a4">${etiquetas}</div>` : etiquetas, f.hoja ? '@page{size:A4;margin:10mm}' : `@page{size:${f.w}mm ${f.h}mm;margin:0}`);
}

/** El QR solo, grande, con su texto debajo. */
export function imprimirQR(url, pie) {
  return imprimirHtml(`<div class="hoja-qr">${qrSvg(url, { margen: 4 })}<b>${esc(pie)}</b></div>`, '@page{margin:12mm}');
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
  const url = t.url(config);
  ctx.fillStyle = '#000'; ctx.textBaseline = 'top';
  // El folio es largo: se reduce la letra lo necesario para que nunca salga cortado.
  const ajustar = (s, base, ancho) => { let n = base; ctx.font = `bold ${pt(n)}px sans-serif`; while (n > 5.5 && ctx.measureText(s).width > ancho) { n -= 0.5; ctx.font = `bold ${pt(n)}px sans-serif`; } return pt(n); };
  if (horizontal) {
    const lado = H - 3 * px;
    dibujarQREnCanvas(ctx, url, Math.round(1.5 * px), Math.round(1.5 * px), lado, { margen: 1 });
    const x = lado + 3 * px, ancho = W - x - 2 * px;
    let y = 3 * px;
    const hc = ajustar(t.cod, 11, ancho); ctx.fillText(recortar(ctx, t.cod, ancho), x, y); y += hc * 1.35;
    ctx.font = `${pt(8)}px sans-serif`;
    for (const linea of [t.nombre, t.color, t.ancho]) { if (linea) { ctx.fillText(recortar(ctx, linea, ancho), x, y); y += pt(8) * 1.35; } }
  } else {
    const lado = W - 6 * px;
    dibujarQREnCanvas(ctx, url, 3 * px, Math.round(1.5 * px), lado, { margen: 1 });
    let y = lado + 2.5 * px;
    ctx.textAlign = 'center';
    const hv = ajustar(t.cod, 9, W - 2 * px); ctx.fillText(recortar(ctx, t.cod, W - 2 * px), W / 2, y); y += hv * 1.3;
    ctx.font = `${pt(7)}px sans-serif`;
    for (const linea of [t.nombre, t.color]) { if (linea && y < H - pt(7)) { ctx.fillText(recortar(ctx, linea, W - 2 * px), W / 2, y); y += pt(7) * 1.3; } }
  }
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo crear la imagen.'))), 'image/png'));
}

/** Solo el código QR, grande, con su margen blanco (para enviarlo o imprimirlo aparte). */
export function qrPNG(url, lado = 1000) {
  const c = document.createElement('canvas');
  c.width = lado; c.height = lado;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, lado, lado);
  dibujarQREnCanvas(ctx, url, 0, 0, lado, { margen: 4 });
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo crear la imagen.'))), 'image/png'));
}
