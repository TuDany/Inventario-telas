// ui.js — Piezas de interfaz compartidas: iconos, formatos, avisos, diálogos, fotos y dictado.

import * as L from './logica.js';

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
  pendiente_revision: 'neutro', pendiente_muestra: 'aviso', pendiente_graduacion: 'aviso', pendiente_material: 'peligro',
  listo_trazo: 'info', trazo_realizado: 'info', material_reservado: 'ok', entregado_corte: 'ok', finalizado: 'neutro',
};
export const nombreEstado = (e) => L.ESTADOS_PEDIDO.find((x) => x[0] === e)?.[1] || e;
export const badgeEstado = (e) => badge(nombreEstado(e), TONO_ESTADO[e] || 'neutro');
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
export async function reducirImagen(archivo, maximo = 1280, calidad = 0.72) {
  let bmp;
  try { bmp = await createImageBitmap(archivo, { imageOrientation: 'from-image' }); } catch {
    bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(archivo); });
  }
  const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
  const esc2 = Math.min(1, maximo / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * esc2); c.height = Math.round(h * esc2);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo procesar la foto.'))), 'image/jpeg', calidad));
}

/** HTML de un campo de foto con "Tomar foto" y "Galería". */
export function campoFoto(clave, etiqueta, fotoIdActual = null) {
  return `<div class="foto-campo" data-foto-campo="${clave}"><div class="foto-prev" ${fotoIdActual ? `data-foto="${fotoIdActual}"` : ''}>${fotoIdActual ? '' : ico('camara')}</div><div class="foto-acc"><strong>${esc(etiqueta)}</strong><div class="fila"><button type="button" class="btn sec chico" data-foto-tomar>Tomar foto</button><button type="button" class="btn sec chico" data-foto-galeria>Galería</button></div><input type="file" accept="image/*" capture="environment" hidden data-foto-in="camara"><input type="file" accept="image/*" hidden data-foto-in="galeria"></div></div>`;
}
/** Conecta los campos de foto; devuelve el objeto donde se acumulan los blobs: { tela: Blob, etiqueta: Blob }. */
export function montarFotos(raiz) {
  const blobs = {};
  for (const c of $$('[data-foto-campo]', raiz)) {
    const clave = c.dataset.fotoCampo;
    const prev = $('.foto-prev', c);
    const recibir = async (inp) => {
      const f = inp.files?.[0];
      if (!f) return;
      try {
        const b = await reducirImagen(f);
        blobs[clave] = b;
        prev.innerHTML = `<img alt="Vista previa" src="${URL.createObjectURL(b)}">`;
        prev.classList.add('con-foto');
      } catch (e) { toast('No se pudo leer la foto. Intenta de nuevo.', 'error'); }
      inp.value = '';
    };
    $('[data-foto-in=camara]', c).addEventListener('change', (e) => recibir(e.target));
    $('[data-foto-in=galeria]', c).addEventListener('change', (e) => recibir(e.target));
    $('[data-foto-tomar]', c).addEventListener('click', () => $('[data-foto-in=camara]', c).click());
    $('[data-foto-galeria]', c).addEventListener('click', () => $('[data-foto-in=galeria]', c).click());
  }
  return blobs;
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

/** Rellena las imágenes marcadas con data-foto="id" (se cargan después de pintar la pantalla). */
export async function cargarFotos(raiz, urlFoto) {
  for (const el of $$('[data-foto]', raiz)) {
    const id = Number(el.dataset.foto);
    if (!id) continue;
    const u = await urlFoto(id);
    if (u) { el.innerHTML = `<img alt="" loading="lazy" src="${u}">`; el.classList.add('con-foto'); }
  }
}
