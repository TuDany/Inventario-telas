// ui.js — Piezas de interfaz compartidas: iconos, formatos, avisos, diálogos, fotos y dictado.

import * as L from './logica.js';
import * as D from './db.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

// ---------- Iconos (SVG de línea) ----------
const ICONOS = {
  inicio: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  rollo: '<circle cx="8.5" cy="12" r="5.5"/><circle cx="8.5" cy="12" r="1.8"/><path d="M8.5 6.5H20v11H8.5"/>',
  qr: '<rect x="3.5" y="3.5" width="6" height="6" rx="1"/><rect x="14.5" y="3.5" width="6" height="6" rx="1"/><rect x="3.5" y="14.5" width="6" height="6" rx="1"/><path d="M14.5 14.5h3v3h-3zM20.5 14.5v0M17.5 20.5h3v-3"/>',
  pedidos: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9zM9 12h6M9 16h6"/>',
  mas: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  camara: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  pin: '<path d="M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.5-6 10-6 10z"/><circle cx="12" cy="11" r="2"/>',
  volver: '<path d="M15 5l-7 7 7 7"/>',
  mas2: '<path d="M12 5v14M5 12h14"/>',
  buscar: '<circle cx="11" cy="11" r="6"/><path d="M16 16l5 5"/>',
  alerta: '<path d="M12 3.5l9.5 16.5h-19z"/><path d="M12 10v4.5M12 17.5v.4"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 18v3"/>',
  imprimir: '<path d="M7 9V3h10v6M7 17H4v-7h16v7h-3"/><rect x="7" y="14" width="10" height="7"/>',
  bajar: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  check: '<path d="M5 12.5l5 5 9-11"/>',
  mover: '<path d="M4 12h16M15 7l5 5-5 5"/>',
  editar: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  muestra: '<path d="M8.5 3.5L4 6l1.5 5H8v9.5h8V11h2.5L20 6l-4.5-2.500c-.5 1.500-2 2.500-3.500 2.500s-3-1-3.5-2.500z"/>',
  trazo: '<path d="M3 16L16 3l5 5L8 21zM7 12l2 2M10 9l2 2M13 6l2 2"/>',
  reportes: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  escudo: '<path d="M12 3l8 3v6c0 4.500-3.400 7.800-8 9-4.600-1.200-8-4.500-8-9V6z"/><path d="M8.500 12l2.500 2.500 4.500-5"/>',
  menu: '<rect x="3.500" y="3.500" width="7" height="7" rx="1.500"/><rect x="13.500" y="3.500" width="7" height="7" rx="1.500"/><rect x="3.500" y="13.500" width="7" height="7" rx="1.500"/><rect x="13.500" y="13.500" width="7" height="7" rx="1.500"/>',
  copiar: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h4"/>',
  compartir: '<circle cx="6" cy="12" r="2.500"/><circle cx="17" cy="5.500" r="2.500"/><circle cx="17" cy="18.500" r="2.500"/><path d="M8.200 10.800l6.600-4M8.200 13.200l6.600 4"/>',
  galeria: '<rect x="3.500" y="4.500" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.800"/><path d="M5 18l5-5 3.500 3.500 2.500-2.500 4 4"/>',
  texto: '<path d="M5 6h14M5 11h14M5 16h9"/>',
  tijeras: '<circle cx="6" cy="7" r="2.500"/><circle cx="6" cy="17" r="2.500"/><path d="M8 8.500L20 18M8 15.500L20 6"/>',
  ajustes: '<circle cx="12" cy="12" r="3"/><path d="M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M18.700 5.300l-2.100 2.100M7.400 16.600l-2.100 2.100"/>',
  ayuda: '<circle cx="12" cy="12" r="9"/><path d="M9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.7.4-1 .9-1 1.700M12 17v.4"/>',
  estrella: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>',
  basura: '<path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13"/>',
  caja: '<path d="M3 8l9-4.500L21 8v8l-9 4.500L3 16zM3 8l9 4.500L21 8M12 12.500v8"/>',
  reloj: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5l3.500 2"/>',
};
export const ico = (n, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONOS[n] || ''}</svg>`;

// ---------- Formatos ----------
const FMT_FECHA = new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
const FMT_HORA = new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
function aDate(f) {
  if (!f) return null;
  const d = String(f).length === 10 ? new Date(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8, 10)) : new Date(f);
  return Number.isNaN(d.getTime()) ? null : d;
}
export const fecha = (f) => { const d = aDate(f); return d ? FMT_FECHA.format(d).replace(/\./g, '') : '—'; };
export const fechaHora = (f) => { const d = aDate(f); return d ? FMT_HORA.format(d).replace(/\./g, '') : '—'; };
export const m = (n) => `${L.formatoM(n)} m`;
export const mSigno = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + L.formatoM(Math.abs(n)) + ' m';

export function textoDias(f) {
  const d = L.diasHasta(f);
  if (d === null) return { texto: 'Sin fecha', tono: 'neutro' };
  if (d < 0) return { texto: `Vencido hace ${-d} ${-d === 1 ? 'día' : 'días'}`, tono: 'peligro' };
  if (d === 0) return { texto: 'Vence hoy', tono: 'peligro' };
  if (d === 1) return { texto: 'Vence mañana', tono: 'aviso' };
  return { texto: `Faltan ${d} días`, tono: d <= 3 ? 'aviso' : 'neutro' };
}

export const badge = (texto, tono = 'neutro') => `<span class="badge b-${tono}">${esc(texto)}</span>`;

const TONO_ESTADO = {
  recibido: 'neutro', pendiente_revision: 'neutro', pendiente_muestra: 'aviso', pendiente_graduacion: 'aviso', pendiente_material: 'peligro',
  listo_trazo: 'info', trazo_realizado: 'info', material_reservado: 'ok', entregado_corte: 'ok', en_corte: 'ok', con_faltante: 'peligro', corte_incompleto: 'peligro', finalizado: 'neutro',
};
export const nombreEstado = (e) => L.ESTADOS_PEDIDO.find((x) => x[0] === e)?.[1] || e;
export const tonoEstado = (e) => TONO_ESTADO[e] || 'neutro';
export const badgeEstado = (e) => badge(nombreEstado(e), tonoEstado(e));
export const badgePrioridad = (p) => badge(`Prioridad ${L.PRIORIDADES.find((x) => x[0] === p)?.[1]?.toLowerCase() || p}`, p === 'alta' ? 'peligro' : p === 'baja' ? 'neutro' : 'info');
export const nombreAprob = (a) => L.APROBACIONES.find((x) => x[0] === a)?.[1] || a;
export const tonoAprob = (a) => (a === 'aprobada' ? 'ok' : a === 'rechazada' ? 'peligro' : a === 'pendiente' ? 'aviso' : 'neutro');

/** Barra que representa el largo original del rollo: verde = disponible, rayado = reservado, vacío = ya consumido. */
export function medidor(rollo, tot) {
  const ini = Math.max(rollo.metrosIniciales, tot.fisico, 0.01);
  const pDisp = Math.max(0, tot.fisico - tot.reservado) / ini * 100;
  const pRes = Math.min(tot.reservado, tot.fisico) / ini * 100;
  const sobre = tot.disponibleCm < 0;
  return `<div class="medidor${sobre ? ' sobre' : ''}" role="img" aria-label="${esc(`Disponible ${m(tot.disponible)}, reservado ${m(tot.reservado)}, físico ${m(tot.fisico)}`)}"><span class="m-disp" style="width:${pDisp.toFixed(2)}%"></span><span class="m-res" style="width:${pRes.toFixed(2)}%"></span></div>`;
}

// ---------- Avisos y diálogos ----------
export function toast(msg, tipo = 'ok') {
  const raiz = document.getElementById('toast-root');
  const d = document.createElement('div');
  d.className = `toast t-${tipo}`;
  d.setAttribute('role', tipo === 'error' ? 'alert' : 'status');
  d.textContent = msg;
  raiz.appendChild(d);
  setTimeout(() => d.classList.add('sale'), 3200);
  setTimeout(() => d.remove(), 3700);
}

/**
 * Diálogo modal. Devuelve una promesa:
 *   - null si se cancela,
 *   - true (o el valor que devuelva leer) si se acepta.
 * leer(el) debe devolver { ok:true, valor } o { ok:false, error } (el diálogo queda abierto mostrando el error).
 */
export function dialogo({ titulo, html = '', aceptar = 'Aceptar', cancelar = 'Cancelar', peligro = false, montar = null, leer = null, soloAviso = false }) {
  return new Promise((resolve) => {
    const raiz = document.getElementById('modal-root');
    const fondo = document.createElement('div');
    fondo.className = 'modal-fondo';
    fondo.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(titulo)}"><h2>${esc(titulo)}</h2><div class="modal-cuerpo">${html}</div><p class="modal-error" role="alert" hidden></p><div class="modal-botones">${soloAviso ? '' : `<button type="button" class="btn sec" data-x="cancelar">${esc(cancelar)}</button>`}<button type="button" class="btn${peligro ? ' btn-peligro' : ''}" data-x="aceptar">${esc(aceptar)}</button></div></div>`;
    raiz.appendChild(fondo);
    document.body.classList.add('modal-abierto');
    const cerrar = (v) => {
      document.removeEventListener('keydown', tecla);
      fondo.remove();
      if (!raiz.children.length) document.body.classList.remove('modal-abierto');
      resolve(v);
    };
    const tecla = (e) => { if (e.key === 'Escape' && !soloAviso) cerrar(null); };
    document.addEventListener('keydown', tecla);
    montar?.(fondo);
    $('[data-x=cancelar]', fondo)?.addEventListener('click', () => cerrar(null));
    $('[data-x=aceptar]', fondo).addEventListener('click', () => {
      if (!leer) return cerrar(true);
      const r = leer(fondo);
      if (!r.ok) {
        const e = $('.modal-error', fondo);
        e.textContent = r.error; e.hidden = false;
        return;
      }
      cerrar(r.valor);
    });
    const primero = $('input:not([type=hidden]), select, textarea', fondo);
    (primero || $('[data-x=aceptar]', fondo)).focus();
  });
}

const lista = (x) => (Array.isArray(x) ? `<ul class="lista-aviso">${x.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : `<p>${esc(x)}</p>`);
export async function confirmar(titulo, mensaje, { aceptar = 'Confirmar', peligro = false } = {}) {
  return (await dialogo({ titulo, html: lista(mensaje), aceptar, peligro })) === true;
}
export function aviso(titulo, mensaje) {
  return dialogo({ titulo, html: lista(mensaje), aceptar: 'Entendido', soloAviso: true });
}

/**
 * Ejecuta una operación del inventario con el manejo común de resultados:
 *  - requiereConfirmacion → pregunta y repite con confirmado:true
 *  - error → diálogo claro
 *  - ok → mensaje de éxito
 */
export async function correr(operacion, { exito = 'Listo', titulo = 'Revisa esto' } = {}) {
  let r = await operacion(false);
  if (r.requiereConfirmacion) {
    if (!(await confirmar('¿Continuar de todos modos?', r.avisos, { aceptar: 'Sí, continuar', peligro: true }))) return { ok: false, cancelado: true };
    r = await operacion(true);
  }
  if (!r.ok) { await aviso(titulo, r.error || 'No se pudo completar la operación.'); return r; }
  if (exito) toast(exito);
  return r;
}

/** Evita dobles toques: deshabilita el botón mientras corre la operación. */
export async function ocupado(boton, fn) {
  if (boton?.disabled) return undefined;
  if (boton) boton.disabled = true;
  try { return await fn(); } catch (e) {
    console.error(e);
    toast(`Ocurrió un error: ${e?.message || e}`, 'error');
    return undefined;
  } finally { if (boton) boton.disabled = false; }
}

// ---------- Campos de formulario ----------
export function campo({ id, etiqueta, valor = '', tipo = 'text', lista: listaId = '', ayuda = '', req = false, extra = '' }) {
  const decimal = tipo === 'decimal';
  return `<label class="campo" for="${id}"><span class="campo-et">${esc(etiqueta)}${req ? ' <i class="req" title="Obligatorio">*</i>' : ''}</span><input id="${id}" name="${id}" type="${decimal ? 'text' : tipo}" ${decimal ? 'inputmode="decimal"' : ''} value="${esc(valor)}" ${listaId ? `list="${listaId}"` : ''} ${extra} autocomplete="off" autocapitalize="sentences">${ayuda ? `<small>${esc(ayuda)}</small>` : ''}</label>`;
}
export function selector({ id, etiqueta, opciones, valor = '', extra = '' }) {
  return `<label class="campo" for="${id}"><span class="campo-et">${esc(etiqueta)}</span><select id="${id}" name="${id}" ${extra}>${opciones.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(valor) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
}
export function areaTexto({ id, etiqueta, valor = '', filas = 3, dictado = true }) {
  return `<label class="campo" for="${id}"><span class="campo-et">${esc(etiqueta)}</span><textarea id="${id}" name="${id}" rows="${filas}">${esc(valor)}</textarea></label>${dictado ? `<button type="button" class="btn sec chico" data-dictar="${id}">${ico('mic')} Dictar</button>` : ''}`;
}
export const datalist = (id, valores) => `<datalist id="${id}">${[...new Set(valores.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')).map((v) => `<option value="${esc(v)}">`).join('')}</datalist>`;
export const val = (raiz, id) => ($(`#${id}`, raiz)?.value ?? '').trim();

// ---------- Fotos ----------
async function abrirImagen(archivo) {
  try { return await createImageBitmap(archivo, { imageOrientation: 'from-image' }); } catch {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('No se pudo leer la imagen.')); i.src = URL.createObjectURL(archivo); });
  }
}
export { abrirImagen };
export function lienzoDe(img, maximo = Infinity) {
  const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight;
  const k = Math.min(1, maximo / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c;
}
export const aBlob = (lienzo, tipo = 'image/jpeg', calidad = 0.85) => new Promise((res, rej) => lienzo.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo procesar la imagen.'))), tipo, calidad));

export async function reducirImagen(archivo, maximo = 1280, calidad = 0.72) {
  return aBlob(lienzoDe(await abrirImagen(archivo), maximo), 'image/jpeg', calidad);
}
/** Copia reducida + miniatura. */
export async function prepararFoto(archivo, maximo = 1600, calidad = 0.8) {
  const grande = lienzoDe(await abrirImagen(archivo), maximo);
  return { blob: await aBlob(grande, 'image/jpeg', calidad), mini: await aBlob(lienzoDe(grande, 320), 'image/jpeg', 0.75) };
}
/** Solo miniatura (cuando la foto original se guarda sin tocar). */
export async function miniatura(archivo) {
  return aBlob(lienzoDe(await abrirImagen(archivo), 360), 'image/jpeg', 0.75);
}

/** Abre la cámara o la galería y entrega los archivos elegidos. */
export function pedirArchivo({ camara = false, varios = false, accept = 'image/*' } = {}) {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept; inp.multiple = varios;
    if (camara) inp.setAttribute('capture', 'environment');
    inp.hidden = true; inp.dataset.pedir = camara ? 'camara' : 'galeria';
    inp.addEventListener('change', () => { const fs = [...(inp.files || [])]; inp.remove(); resolve(fs); });
    inp.addEventListener('cancel', () => { inp.remove(); resolve([]); });
    document.body.appendChild(inp);
    inp.click();
  });
}

/** HTML de un campo de foto con "Cámara" y "Galería". */
export function campoFoto(clave, etiqueta, fotoIdActual = null) {
  return `<div class="foto-campo" data-foto-campo="${clave}"><div class="foto-prev" ${fotoIdActual ? `data-mini="${fotoIdActual}"` : ''}>${fotoIdActual ? '' : ico('camara')}</div><div class="foto-acc"><strong>${esc(etiqueta)}</strong><div class="fila"><button type="button" class="btn sec chico" data-foto-tomar>${ico('camara')}Cámara</button><button type="button" class="btn sec chico" data-foto-galeria>${ico('galeria')}Galería</button></div><input type="file" accept="image/*" capture="environment" hidden data-foto-in="camara"><input type="file" accept="image/*" hidden data-foto-in="galeria"></div></div>`;
}
/**
 * Conecta los campos de foto; devuelve el objeto donde se acumulan: { clave: foto }.
 * procesar(archivo) decide qué se guarda (por defecto copia reducida + miniatura).
 */
export function montarFotos(raiz, { procesar = prepararFoto, alElegir = null } = {}) {
  const fotos = {};
  for (const c of $$('[data-foto-campo]', raiz)) {
    const clave = c.dataset.fotoCampo;
    const prev = $('.foto-prev', c);
    const recibir = async (inp) => {
      const f = inp.files?.[0];
      if (!f) return;
      try {
        const r = await procesar(f);
        fotos[clave] = r;
        prev.innerHTML = `<img alt="Vista previa" src="${URL.createObjectURL(r.trabajo?.mini || r.mini || r.blob || r)}">`;
        prev.classList.add('con-foto');
        alElegir?.(clave, f);
      } catch (e) { console.error(e); toast('No se pudo leer la foto. Intenta de nuevo.', 'error'); }
      inp.value = '';
    };
    $('[data-foto-in=camara]', c).addEventListener('change', (e) => recibir(e.target));
    $('[data-foto-in=galeria]', c).addEventListener('change', (e) => recibir(e.target));
    $('[data-foto-tomar]', c).addEventListener('click', () => $('[data-foto-in=camara]', c).click());
    $('[data-foto-galeria]', c).addEventListener('click', () => $('[data-foto-in=galeria]', c).click());
  }
  return fotos;
}

/** Visor de una foto guardada. */
export async function verFoto(id, titulo, nombreDescarga = '') {
  const u = await D.urlFoto(id);
  if (!u) return;
  await dialogo({
    titulo, aceptar: 'Cerrar', soloAviso: true,
    html: `<a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="${esc(titulo)}" style="width:100%;border-radius:12px;display:block"></a>${nombreDescarga ? `<a class="btn sec ancho" href="${u}" download="${esc(nombreDescarga)}">${ico('bajar')}Descargar</a>` : ''}`,
  });
}

// ---------- Dictado por voz ----------
export function montarDictado(raiz) {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  for (const b of $$('[data-dictar]', raiz)) {
    let rec = null;
    b.addEventListener('click', () => {
      if (!Rec) { toast('Este navegador no tiene dictado dentro de la app. Usa el micrófono del teclado de Android.', 'aviso'); return; }
      if (rec) { rec.stop(); return; }
      const area = document.getElementById(b.dataset.dictar);
      rec = new Rec();
      rec.lang = 'es-MX'; rec.interimResults = false; rec.continuous = false;
      b.classList.add('grabando');
      rec.onresult = (ev) => {
        const t = [...ev.results].map((r) => r[0].transcript).join(' ').trim();
        if (t) area.value = (area.value ? area.value.trimEnd() + ' ' : '') + t;
      };
      rec.onerror = (ev) => toast(ev.error === 'not-allowed' ? 'Permite el micrófono para dictar.' : 'No se pudo dictar (el dictado necesita internet).', 'aviso');
      rec.onend = () => { rec = null; b.classList.remove('grabando'); };
      try { rec.start(); } catch { rec = null; b.classList.remove('grabando'); }
    });
  }
}

/** Rellena las imágenes marcadas con data-foto="id" (completa) o data-mini="id" (miniatura). */
export async function cargarFotos(raiz) {
  for (const el of $$('[data-foto], [data-mini]', raiz)) {
    const mini = el.dataset.mini !== undefined;
    const id = Number(mini ? el.dataset.mini : el.dataset.foto);
    if (!id) continue;
    const u = await (mini ? D.urlMini(id) : D.urlFoto(id));
    if (u) { el.innerHTML = `<img alt="" loading="lazy" src="${u}">`; el.classList.add('con-foto'); }
  }
}

export async function copiarTexto(texto) {
  try { await navigator.clipboard.writeText(texto); toast(`Copiado: ${texto}`); } catch { await aviso('Copia este texto', texto); }
}
