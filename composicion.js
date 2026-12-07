// composicion.js — «Crear imagen para imprimir»: una hoja carta con la fotografía elegida, el modelo y el patrón.
// Nada más: ni tela, ni forro, ni descripción, ni datos del inventario.

import * as D from './db.js';
import { muestraPorId, recargar } from './estado.js';
import { $, $$, esc, ico, fecha, toast, aviso, ocupado, abrirImagen, aBlob, lienzoDe, cargarFotos } from './ui.js';
import { ruta, alSalir, refrescar } from './nucleo.js';
import { imprimirHtml } from './etiquetas.js';
import { descargar, puedeCompartirArchivos, compartirArchivo } from './exportar.js';
import { fotosOrdenadas, nombreArchivo } from './muestras.js';

// Tamaño carta a 300 puntos por pulgada.
export const CARTA = { w: 2550, h: 3300 };
const VISTA = { frontal: 'Frontal', trasera: 'Trasera', extra: 'Adicional' };

/** Todas las imágenes que se pueden poner: cada original y cada una de sus versiones. */
export function fuentesDe(x) {
  const out = [];
  for (const f of fotosOrdenadas(x)) {
    out.push({ id: `${f.clave}:`, foto: f.clave, version: null, fotoId: f.originalId, miniId: f.trabajoId, vista: f.vista, clase: 'original', texto: `${VISTA[f.vista]} · original` });
    (f.versiones || []).forEach((v) => out.push({ id: `${f.clave}:${v.clave}`, foto: f.clave, version: v.clave, fotoId: v.fotoId, miniId: v.fotoId, vista: f.vista, clase: v.clase, texto: `${VISTA[f.vista]} · ${v.clase === 'ia' ? 'IA' : 'mejorada'}` }));
  }
  return out;
}

/** Selección inicial: frontal y trasera, prefiriendo la última versión mejorada. Nunca una de IA. */
function seleccionInicial(fuentes) {
  const mejor = (vista) => { const l = fuentes.filter((s) => s.vista === vista && s.clase !== 'ia'); return [...l].reverse().find((s) => s.clase === 'mejorada') || l[0]; };
  const sel = [mejor('frontal'), mejor('trasera')].filter(Boolean);
  if (!sel.length) { const s = fuentes.find((y) => y.clase !== 'ia'); if (s) sel.push(s); }
  return sel.map((s) => s.id);
}

function textoAjustado(ctx, texto, x, y, ancho, base, minimo = 56) {
  let n = base;
  ctx.font = `700 ${n}px Arial, Helvetica, sans-serif`;
  while (n > minimo && ctx.measureText(texto).width > ancho) { n -= 4; ctx.font = `700 ${n}px Arial, Helvetica, sans-serif`; }
  if (ctx.measureText(texto).width <= ancho) { ctx.fillText(texto, x, y); return; }
  // demasiado largo incluso en pequeño: dos renglones
  const palabras = texto.split(' ');
  let a = '';
  while (palabras.length && ctx.measureText(`${a} ${palabras[0]}`.trim()).width <= ancho) a = `${a} ${palabras.shift()}`.trim();
  if (!a) { ctx.fillText(texto, x, y, ancho); return; }
  ctx.fillText(a, x, y - n * 0.55);
  ctx.fillText(palabras.join(' '), x, y + n * 0.55, ancho);
}

/** imagenes: [{ img, esIA }]. disposicion: 'lado' | 'pila' */
export function dibujarComposicion(canvas, { modelo, patron, imagenes, disposicion = 'lado' }) {
  const { w: W, h: H } = CARTA;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingQuality = 'high';
  const M = 150, pie = 640;
  const area = { x: M, y: M, w: W - 2 * M, h: H - pie - M - 60 };
  const n = imagenes.length, hueco = 70;
  const lado = disposicion === 'lado';
  imagenes.forEach(({ img, esIA }, i) => {
    const cw = n > 1 && lado ? (area.w - hueco) / 2 : area.w;
    const ch = n > 1 && !lado ? (area.h - hueco) / 2 : area.h;
    const cx = area.x + (n > 1 && lado ? i * (cw + hueco) : 0);
    const cy = area.y + (n > 1 && !lado ? i * (ch + hueco) : 0);
    const nota = esIA ? 70 : 0;
    const iw = img.width || img.naturalWidth, ih = img.height || img.naturalHeight;
    const k = Math.min(cw / iw, (ch - nota) / ih);
    const dw = iw * k, dh = ih * k;
    const dx = cx + (cw - dw) / 2, dy = cy + (ch - nota - dh) / 2;
    ctx.drawImage(img, dx, dy, dw, dh);
    if (esIA) { ctx.fillStyle = '#333'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '400 44px Arial, Helvetica, sans-serif'; ctx.fillText('Imagen generada con IA', cx + cw / 2, dy + dh + 40); }
  });
  const yLinea = H - pie;
  ctx.fillStyle = '#111'; ctx.fillRect(M, yLinea, W - 2 * M, 6);
  const campos = [['MODELO', String(modelo || '').trim()], ['PATRÓN', String(patron || '').trim()]].filter((c) => c[1]);
  const ancho = (W - 2 * M - (campos.length - 1) * 100) / Math.max(1, campos.length);
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  campos.forEach(([rotulo, valor], i) => {
    const x = M + i * (ancho + 100);
    ctx.fillStyle = '#555'; ctx.font = '700 72px Arial, Helvetica, sans-serif'; ctx.fillText(rotulo, x, yLinea + 130);
    ctx.fillStyle = '#000'; textoAjustado(ctx, valor, x, yLinea + 330, ancho, 210, 100);
  });
  return canvas;
}

ruta('/muestra/:id/imprimir', 'mas', async ({ id }) => {
  const x = muestraPorId(id);
  if (!x) return { titulo: 'Muestra no encontrada', atras: '#/muestras', html: '<div class="panel vacio"><a class="btn" href="#/muestras">Ver muestras</a></div>' };
  const fuentes = fuentesDe(x);
  if (!fuentes.length) return { titulo: 'Imagen para imprimir', atras: `#/muestra/${x.id}`, html: `<div class="panel vacio"><p>Esta muestra no tiene fotos.</p><a class="btn" href="#/muestra/${x.id}">Agregar fotos</a></div>` };
  let sel = seleccionInicial(fuentes);
  if (!sel.length) sel = [fuentes[0].id];
  let disposicion = 'lado';

  const opciones = () => fuentes.map((s) => `<button type="button" class="tira-item ${sel.includes(s.id) ? 'marcada' : ''}" data-fuente="${s.id}" aria-pressed="${sel.includes(s.id)}"><span class="foto-prev" data-mini="${s.miniId}"></span><em class="${s.clase === 'ia' ? 'es-ia' : ''}">${esc(s.texto)}</em>${sel.includes(s.id) ? `<i>${sel.indexOf(s.id) + 1}</i>` : ''}</button>`).join('');
  const html = `
    ${!x.modelo || !x.patron ? `<a class="alerta a-aviso" href="#/muestra/${x.id}/editar">${ico('alerta')}<div><strong>Falta ${!x.modelo ? 'el modelo' : 'el patrón'}</strong><span>Toca para completarlo.</span></div></a>` : ''}
    <div class="panel pila-chica"><b>Elige 1 o 2 fotos</b><div class="tira grande" id="fuentes">${opciones()}</div>
      <div class="segmentos" id="disp" ${sel.length < 2 ? 'hidden' : ''}><button type="button" data-disp="lado" class="activo">Lado a lado</button><button type="button" data-disp="pila">Arriba y abajo</button></div></div>
    <div class="vista-carta seccion"><canvas id="carta" aria-label="Vista previa de la hoja carta"></canvas></div>
    <div class="casillas dos acciones-exp">
      <button type="button" class="casilla accion principal" id="b-guardar">${ico('check')}<span>Guardar en la muestra</span></button>
      <button type="button" class="casilla accion" id="b-imprimir">${ico('imprimir')}<span>Imprimir</span></button>
      <button type="button" class="casilla accion" id="b-png">${ico('bajar')}<span>Descargar PNG</span></button>
      <button type="button" class="casilla accion" id="b-jpg">${ico('bajar')}<span>Descargar JPG</span></button>
    </div>
    ${puedeCompartirArchivos() ? `<button type="button" class="btn sec ancho seccion" id="b-compartir">${ico('compartir')}Guardar en el celular o compartir</button>` : ''}
    <button type="button" class="btn sec ancho seccion" id="b-regenerar">Regenerar composición</button>
    <p class="chico-txt" style="margin:8px 2px">Carta, 2550 × 3300 px. Solo salen foto, modelo y patrón.</p>
    ${x.composiciones?.length ? `<div class="seccion"><h2>Guardadas</h2><div class="tira grande">${[...x.composiciones].reverse().map((c) => `<button type="button" class="tira-item" data-retomar="${c.clave}"><span class="foto-prev carta" data-mini="${c.fotoId}"></span><em>Volver a editar · ${fecha(c.fecha)}</em></button>`).join('')}</div></div>` : ''}`;

  return {
    titulo: 'Imagen para imprimir', atras: `#/muestra/${x.id}`, html,
    despues: (raiz) => {
      cargarFotos(raiz);
      const canvas = $('#carta', raiz);
      const cache = new Map();
      let turno = 0, vivo = true;
      alSalir(() => { vivo = false; });
      const imagen = async (s) => {
        if (!cache.has(s.fotoId)) cache.set(s.fotoId, lienzoDe(await abrirImagen(await D.blobFoto(s.fotoId)), 3000));
        return cache.get(s.fotoId);
      };
      const elegidas = () => sel.map((i) => fuentes.find((s) => s.id === i)).filter(Boolean);
      const generar = async () => {
        const mio = ++turno;
        canvas.dataset.listo = '';
        const imagenes = [];
        for (const s of elegidas()) imagenes.push({ img: await imagen(s), esIA: s.clase === 'ia' });
        if (!vivo || mio !== turno) return;
        dibujarComposicion(canvas, { modelo: x.modelo, patron: x.patron, imagenes, disposicion });
        canvas.dataset.listo = '1';
      };
      const marcar = () => { $('#fuentes', raiz).innerHTML = opciones(); cargarFotos($('#fuentes', raiz)); $('#disp', raiz).hidden = sel.length < 2; };
      const nombre = (ext) => `${nombreArchivo(`${x.modelo || ''}-${x.patron || ''}`)}-carta.${ext}`;
      let generando = generar();
      const archivo = async (tipo) => { await generando; return aBlob(canvas, tipo, 0.94); };

      raiz.addEventListener('click', (e) => {
        const f = e.target.closest('[data-fuente]');
        if (f) {
          const i = f.dataset.fuente;
          if (sel.includes(i)) { if (sel.length === 1) { toast('Debe quedar al menos una foto.', 'aviso'); return; } sel = sel.filter((s) => s !== i); }
          else sel = [...sel, i].slice(-2);
          marcar(); generando = generar();
          return;
        }
        const d = e.target.closest('[data-disp]');
        if (d) { disposicion = d.dataset.disp; $$('[data-disp]', raiz).forEach((b) => b.classList.toggle('activo', b === d)); generando = generar(); return; }
        const r = e.target.closest('[data-retomar]');
        if (r) {
          const c = x.composiciones.find((y) => y.clave === r.dataset.retomar);
          const validas = (c.fuentes?.sel || []).filter((i) => fuentes.some((s) => s.id === i));
          if (!validas.length) { toast('Las fotos de esa imagen ya no están.', 'aviso'); return; }
          sel = validas; disposicion = c.fuentes.disposicion || 'lado';
          $$('[data-disp]', raiz).forEach((b) => b.classList.toggle('activo', b.dataset.disp === disposicion));
          marcar(); generando = generar(); canvas.scrollIntoView({ behavior: 'smooth' });
        }
      });
      const al = (sl, fn) => $(sl, raiz)?.addEventListener('click', (e) => ocupado(e.currentTarget, async () => { try { await fn(); } catch (err) { if (err?.name !== 'AbortError') throw err; } }));
      al('#b-png', async () => { descargar(nombre('png'), await archivo('image/png')); toast('PNG descargado'); });
      al('#b-jpg', async () => { descargar(nombre('jpg'), await archivo('image/jpeg')); toast('JPG descargado'); });
      al('#b-compartir', async () => compartirArchivo(nombre('jpg'), await archivo('image/jpeg'), x.modelo || x.patron));
      al('#b-imprimir', async () => { const u = URL.createObjectURL(await archivo('image/jpeg')); await imprimirHtml(`<img class="hoja-carta" src="${u}" alt="">`, '@page{size:letter;margin:0}'); });
      al('#b-regenerar', async () => { cache.clear(); generando = generar(); await generando; toast('Composición regenerada'); });
      al('#b-guardar', async () => {
        await generando;
        const blob = await aBlob(canvas, 'image/jpeg', 0.94);
        const mini = await aBlob(lienzoDe(canvas, 420), 'image/jpeg', 0.8);
        const r = await D.guardarComposicion(x.id, { foto: { blob, mini }, fuentes: { sel, disposicion }, esIA: elegidas().some((s) => s.clase === 'ia') });
        if (!r.ok) { await aviso('No se pudo guardar', r.error); return; }
        await recargar(); toast('Guardada en la ficha (las anteriores se conservan)'); await refrescar();
      });
    },
  };
});
