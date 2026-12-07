// editor.js — Fotografía mejorada (opción B): luz, contraste, nitidez, sombras, fondo, encuadre y motas.
// Todo se calcula en el teléfono a partir de la ORIGINAL, que nunca se modifica. No se dibuja ni inventa nada.

import * as D from './db.js';
import { muestraPorId, recargar } from './estado.js';
import { $, $$, esc, ico, toast, aviso, confirmar, ocupado, dialogo, abrirImagen, aBlob, lienzoDe } from './ui.js';
import { ruta, irA, alSalir } from './nucleo.js';
import { mejorar, retocar, AJUSTES_NEUTROS } from './imagen.js';
import { descargar } from './exportar.js';
import { nombreArchivo } from './muestras.js';

const BASE = { ...AJUSTES_NEUTROS, giro: 0, enderezar: 0, recorte: null, retoques: [] };
const DESLIZADORES = [
  ['brillo', 'Brillo', -60, 60], ['contraste', 'Contraste', -40, 60], ['sombras', 'Reducir sombras', 0, 100],
  ['nitidez', 'Nitidez', 0, 100], ['saturacion', 'Intensidad de color', -20, 20], ['fondo', 'Aclarar fondo liso', 0, 100],
];

/** Gira, endereza y recorta la imagen y la entrega en un lienzo de como mucho "maximo" píxeles. */
export function geometria(img, a, maximo) {
  const bw = img.width || img.naturalWidth, bh = img.height || img.naturalHeight;
  const cuarto = a.giro % 180 !== 0;
  const W = cuarto ? bh : bw, H = cuarto ? bw : bh;
  const r = a.recorte || { x: 0, y: 0, w: 1, h: 1 };
  const cw = r.w * W, ch = r.h * H;
  const k = Math.min(1, maximo / Math.max(cw, ch));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(cw * k)); c.height = Math.max(1, Math.round(ch * k));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = 'high';
  const th = (a.enderezar || 0) * Math.PI / 180;
  // al inclinar se amplía lo justo para que no queden esquinas vacías
  const s = Math.cos(Math.abs(th)) + Math.sin(Math.abs(th)) * Math.max(W / H, H / W);
  ctx.scale(k, k);
  ctx.translate(-r.x * W, -r.y * H);
  ctx.translate(W / 2, H / 2);
  ctx.rotate(th); ctx.scale(s, s);
  ctx.rotate(a.giro * Math.PI / 180);
  ctx.drawImage(img, -bw / 2, -bh / 2);
  return c;
}

/** Aplica luz/color y retoques a un lienzo (devuelve otro lienzo). */
export function revelar(base, a) {
  const { width: w, height: h } = base;
  const img = base.getContext('2d').getImageData(0, 0, w, h);
  const out = mejorar(img.data, w, h, a);
  for (const q of a.retoques) retocar(out, w, h, q.x * w, q.y * h, Math.max(2, q.r * Math.max(w, h)));
  img.data.set(out);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').putImageData(img, 0, 0);
  return c;
}

ruta('/muestra/:id/mejorar/:clave', 'mas', async ({ id, clave }, q) => {
  const x = muestraPorId(id);
  const f = x?.fotos.find((y) => y.clave === clave);
  if (!f) return { titulo: 'Foto no encontrada', atras: '#/muestras', html: '<div class="panel vacio"><a class="btn" href="#/muestras">Ver muestras</a></div>' };
  const blob = await D.blobFoto(f.originalId);
  const img = await abrirImagen(blob);
  const previa = f.versiones?.find((v) => v.clave === q.get('v')) || [...(f.versiones || [])].reverse().find((v) => v.clase === 'mejorada');
  const a = structuredClone(previa?.ajustes ? { ...BASE, ...previa.ajustes } : BASE);

  const html = `
    <div class="editor-lienzo" id="marco"><canvas id="vista-ed"></canvas><div id="seleccion" hidden></div></div>
    <div class="fila-iconos centrada"><button type="button" class="btn sec chico" id="b-comparar">${ico('galeria')}Ver original</button><button type="button" class="btn chico cinta" id="b-auto">${ico('estrella')}Auto</button><button type="button" class="btn sec chico" id="b-reset">Restablecer</button></div>
    <div class="panel pila-chica">
      <label class="interruptor"><input type="checkbox" id="autoLuz"><span>Corregir iluminación</span></label>
      ${DESLIZADORES.map(([id2, t, min, max]) => `<label class="deslizador" for="d-${id2}"><span>${t}<b id="v-${id2}">0</b></span><input type="range" id="d-${id2}" data-d="${id2}" min="${min}" max="${max}" step="1"></label>`).join('')}
      <label class="interruptor"><input type="checkbox" id="suavizar"><span>Suavizar grano</span></label>
      <p class="chico-txt">«Aclarar fondo» solo sirve con fondo liso y distinto a la prenda: revisa que no la cambie.</p>
    </div>
    <div class="panel seccion pila-chica"><b>Encuadre y motas</b>
      <div class="fila-iconos"><button type="button" class="btn sec chico" id="b-giro">Girar 90°</button><button type="button" class="btn sec chico" id="b-recortar">Recortar</button><button type="button" class="btn sec chico" id="b-mota">Quitar mota</button></div>
      <label class="deslizador" for="d-enderezar"><span>Enderezar<b id="v-enderezar">0°</b></span><input type="range" id="d-enderezar" data-d="enderezar" min="-10" max="10" step="0.5"></label>
      <div id="modo-ayuda" class="alerta a-info" hidden><div><span id="modo-texto"></span></div></div>
      <div class="fila-iconos"><button type="button" class="btn chico" id="b-aplicar-recorte" hidden>Aplicar recorte</button><button type="button" class="btn sec chico" id="b-sin-recorte" hidden>Quitar recorte</button><button type="button" class="btn sec chico" id="b-deshacer" hidden>Deshacer mota</button></div>
    </div>
    <button type="button" class="btn ancho seccion" id="b-guardar">${ico('check')}Guardar como versión mejorada</button>
    <p class="chico-txt" style="margin:8px 2px">La original se conserva. Las versiones anteriores también.</p>`;

  return {
    titulo: 'Mejorar foto', atras: `#/muestra/${x.id}`, html,
    despues: (raiz) => {
      const vista = $('#vista-ed', raiz), marco = $('#marco', raiz), sel = $('#seleccion', raiz);
      let base = null, modo = null, comparando = false, pendiente = null, cambios = false, corte = null, vivo = true;
      alSalir(() => { vivo = false; clearTimeout(pendiente); });

      const dibujar = () => {
        if (!vivo) return;
        const c = comparando ? base : revelar(base, a);
        vista.width = c.width; vista.height = c.height;
        vista.getContext('2d').drawImage(c, 0, 0);
        vista.dataset.listo = String(Number(vista.dataset.listo || 0) + 1);
      };
      const programar = (ms = 90) => { clearTimeout(pendiente); pendiente = setTimeout(dibujar, ms); };
      const rehacer = () => { base = geometria(img, a, 900); programar(0); };
      const controles = () => {
        $('#autoLuz', raiz).checked = a.autoLuz; $('#suavizar', raiz).checked = a.suavizar;
        for (const [k2] of DESLIZADORES) { $(`#d-${k2}`, raiz).value = a[k2]; $(`#v-${k2}`, raiz).textContent = a[k2]; }
        $('#d-enderezar', raiz).value = a.enderezar; $('#v-enderezar', raiz).textContent = `${a.enderezar}°`;
        $('#b-sin-recorte', raiz).hidden = !a.recorte;
        $('#b-deshacer', raiz).hidden = !a.retoques.length;
      };
      const ponerModo = (m) => {
        modo = modo === m ? null : m; corte = null; sel.hidden = true;
        marco.classList.toggle('tocando', !!modo);
        $('#b-recortar', raiz).classList.toggle('activo', modo === 'recortar');
        $('#b-mota', raiz).classList.toggle('activo', modo === 'mota');
        $('#b-aplicar-recorte', raiz).hidden = true;
        $('#modo-ayuda', raiz).hidden = !modo;
        $('#modo-texto', raiz).textContent = modo === 'recortar' ? 'Arrastra sobre la foto para marcar lo que se queda.' : 'Toca la mota o pelusa. Solo para puntos pequeños que no son parte de la prenda.';
        if (modo) marco.scrollIntoView({ block: 'start', behavior: 'smooth' });
      };
      const geometriaCambio = () => { if (a.retoques.length) { a.retoques = []; toast('Al cambiar el encuadre se quitaron las motas marcadas.', 'aviso'); } cambios = true; controles(); rehacer(); };

      $$('[data-d]', raiz).forEach((s) => s.addEventListener('input', () => {
        const k2 = s.dataset.d; a[k2] = Number(s.value); cambios = true;
        if (k2 === 'enderezar') geometriaCambio(); else { $(`#v-${k2}`, raiz).textContent = a[k2]; programar(); }
      }));
      for (const k2 of ['autoLuz', 'suavizar']) $(`#${k2}`, raiz).addEventListener('change', (e) => { a[k2] = e.target.checked; cambios = true; programar(0); });
      $('#b-auto', raiz).addEventListener('click', () => { Object.assign(a, { autoLuz: true, sombras: 30, contraste: 5, nitidez: 30 }); cambios = true; controles(); programar(0); });
      $('#b-reset', raiz).addEventListener('click', () => { Object.assign(a, structuredClone(BASE)); ponerModo(null); cambios = true; controles(); rehacer(); });
      $('#b-comparar', raiz).addEventListener('click', (e) => { comparando = !comparando; e.currentTarget.classList.toggle('activo', comparando); programar(0); });
      $('#b-giro', raiz).addEventListener('click', () => { a.giro = (a.giro + 90) % 360; a.recorte = null; geometriaCambio(); });
      $('#b-recortar', raiz).addEventListener('click', () => ponerModo('recortar'));
      $('#b-mota', raiz).addEventListener('click', () => ponerModo('mota'));
      $('#b-sin-recorte', raiz).addEventListener('click', () => { a.recorte = null; geometriaCambio(); });
      $('#b-deshacer', raiz).addEventListener('click', () => { a.retoques.pop(); cambios = true; controles(); programar(0); });

      const punto = (e) => { const r = vista.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
      let origen = null;
      const pintarSel = () => {
        const r = vista.getBoundingClientRect(), m = marco.getBoundingClientRect();
        Object.assign(sel.style, { left: `${r.left - m.left + corte.x * r.width}px`, top: `${r.top - m.top + corte.y * r.height}px`, width: `${corte.w * r.width}px`, height: `${corte.h * r.height}px` });
        sel.hidden = false;
      };
      vista.addEventListener('pointerdown', (e) => {
        if (modo === 'recortar') { origen = punto(e); vista.setPointerCapture?.(e.pointerId); e.preventDefault(); }
        else if (modo === 'mota') { const p = punto(e); a.retoques.push({ x: p.x, y: p.y, r: 0.012 }); cambios = true; controles(); programar(0); }
      });
      vista.addEventListener('pointermove', (e) => {
        if (!origen) return;
        const p = punto(e);
        corte = { x: Math.min(p.x, origen.x), y: Math.min(p.y, origen.y), w: Math.abs(p.x - origen.x), h: Math.abs(p.y - origen.y) };
        pintarSel();
      });
      const soltar = () => { if (!origen) return; origen = null; $('#b-aplicar-recorte', raiz).hidden = !(corte && corte.w > 0.1 && corte.h > 0.1); };
      vista.addEventListener('pointerup', soltar);
      vista.addEventListener('pointercancel', soltar);
      $('#b-aplicar-recorte', raiz).addEventListener('click', () => {
        const r = a.recorte || { x: 0, y: 0, w: 1, h: 1 };
        a.recorte = { x: r.x + corte.x * r.w, y: r.y + corte.y * r.h, w: corte.w * r.w, h: corte.h * r.h };
        ponerModo(null); geometriaCambio();
      });

      $('#b-guardar', raiz).addEventListener('click', (e) => ocupado(e.currentTarget, async () => {
        if (!cambios && !previa && !(await confirmar('Sin cambios', ['No moviste ningún ajuste. ¿Guardar de todos modos una copia?'], { aceptar: 'Guardar copia' }))) return;
        toast('Procesando en buena resolución…', 'aviso');
        await new Promise((r) => setTimeout(r, 60));
        const final = revelar(geometria(img, a, 2800), a);
        const foto = { blob: await aBlob(final, 'image/jpeg', 0.92), mini: await aBlob(lienzoDe(final, 320), 'image/jpeg', 0.75) };
        const r = await D.agregarVersion(x.id, f.clave, { clase: 'mejorada', foto, ajustes: structuredClone(a) });
        if (!r.ok) { await aviso('No se pudo guardar', r.error); return; }
        await recargar();
        const nombre = `${nombreArchivo(`${x.modelo || x.patron}-${f.vista}-mejorada`)}.jpg`;
        await dialogo({
          titulo: 'Versión guardada', aceptar: 'Listo', soloAviso: true,
          html: `<img class="imagen-grande" alt="Foto mejorada" src="${URL.createObjectURL(foto.blob)}"><button type="button" class="btn ancho" id="g-bajar">${ico('bajar')}Bajar al teléfono</button><p class="chico-txt">${esc(final.width)} × ${esc(final.height)} px</p>`,
          montar: (el) => $('#g-bajar', el).addEventListener('click', () => { descargar(nombre, foto.blob); toast('Imagen descargada'); }),
        });
        irA(`#/muestra/${x.id}`);
      }));

      controles();
      rehacer();
    },
  };
});
