// respaldo.js — «Respaldar información»: un solo archivo .zip con todos los registros y todas las fotos.
//
// Dentro del .zip:
//   respaldo.json      todos los registros (rollos, movimientos, pedidos, trazos, muestras…)
//   fotos/…            cada fotografía tal como está guardada (las originales, sin volver a comprimir)
//   LEEME.txt          cómo restaurarlo
// También restaura los respaldos .json de la versión anterior de la app.

import * as L from './logica.js';
import * as D from './db.js';
import { E, recargar } from './estado.js';
import { $, esc, ico, fechaHora, toast, dialogo, aviso, ocupado } from './ui.js';
import { ruta, irA, refrescar } from './nucleo.js';
import { crc32, crearXlsx, tablasExportables, descargar, sello } from './exportar.js';

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'image/gif': 'gif' };
const extension = (tipo) => EXT[String(tipo || '').toLowerCase()] || 'bin';

export const megas = (n) => (n == null ? '—' : n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(1)} GB`);
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// =====================================================================
// ZIP (sin compresión: las fotos ya vienen comprimidas)
// =====================================================================

/** archivos: [{ nombre, datos: Blob | string }]. Las fotos pasan como Blob, así no se cargan todas a la vez. */
export async function zipDeBlobs(archivos) {
  const enc = new TextEncoder();
  const d = new Date();
  const hora = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const fecha = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const partes = [], centrales = [];
  let offset = 0;
  for (const a of archivos) {
    const nombre = enc.encode(a.nombre);
    const cuerpo = typeof a.datos === 'string' ? new Blob([enc.encode(a.datos)]) : a.datos;
    const crc = crc32(new Uint8Array(await cuerpo.arrayBuffer()));
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(10, hora, true); lh.setUint16(12, fecha, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, cuerpo.size, true); lh.setUint32(22, cuerpo.size, true); lh.setUint16(26, nombre.length, true);
    partes.push(new Uint8Array(lh.buffer), nombre, cuerpo);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(12, hora, true); ch.setUint16(14, fecha, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, cuerpo.size, true); ch.setUint32(24, cuerpo.size, true); ch.setUint16(28, nombre.length, true);
    ch.setUint32(42, offset, true);
    centrales.push(new Uint8Array(ch.buffer), nombre);
    offset += 30 + nombre.length + cuerpo.size;
  }
  const tam = centrales.reduce((s, x) => s + x.length, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, archivos.length, true); fin.setUint16(10, archivos.length, true);
  fin.setUint32(12, tam, true); fin.setUint32(16, offset, true);
  return new Blob([...partes, ...centrales, new Uint8Array(fin.buffer)], { type: 'application/zip' });
}

const DANADO = 'El archivo está incompleto o dañado.';

/** Devuelve Map(nombre → leer(): Promise<Uint8Array>), comprobando la suma de cada archivo. */
export async function leerZip(blob) {
  const cola = new Uint8Array(await blob.slice(Math.max(0, blob.size - 65557)).arrayBuffer());
  let p = -1;
  for (let i = cola.length - 22; i >= 0; i--) {
    if (cola[i] === 0x50 && cola[i + 1] === 0x4b && cola[i + 2] === 0x05 && cola[i + 3] === 0x06) { p = i; break; }
  }
  if (p < 0) throw new Error(DANADO);
  const fin = new DataView(cola.buffer, cola.byteOffset + p, 22);
  const total = fin.getUint16(10, true), tam = fin.getUint32(12, true), ini = fin.getUint32(16, true);
  if (ini + tam > blob.size) throw new Error(DANADO);
  const central = new Uint8Array(await blob.slice(ini, ini + tam).arrayBuffer());
  const dv = new DataView(central.buffer);
  const dec = new TextDecoder();
  const out = new Map();
  let o = 0;
  for (let n = 0; n < total; n++) {
    if (o + 46 > central.length || dv.getUint32(o, true) !== 0x02014b50) throw new Error(DANADO);
    const metodo = dv.getUint16(o + 10, true), crc = dv.getUint32(o + 16, true), comp = dv.getUint32(o + 20, true), real = dv.getUint32(o + 24, true);
    const ln = dv.getUint16(o + 28, true), le = dv.getUint16(o + 30, true), lc = dv.getUint16(o + 32, true), local = dv.getUint32(o + 42, true);
    const nombre = dec.decode(central.subarray(o + 46, o + 46 + ln));
    o += 46 + ln + le + lc;
    out.set(nombre, async () => {
      const h = new DataView(await blob.slice(local, local + 30).arrayBuffer());
      if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50) throw new Error(DANADO);
      const d0 = local + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      let trozo = blob.slice(d0, d0 + comp);
      if (metodo === 8) trozo = await new Response(trozo.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();   // por si alguien volvió a comprimirlo
      else if (metodo !== 0) throw new Error('El archivo .zip usa un formato que no se puede leer.');
      const bytes = new Uint8Array(await trozo.arrayBuffer());
      if (bytes.length !== real || crc32(bytes) !== crc) throw new Error(DANADO);
      return bytes;
    });
  }
  return out;
}

// =====================================================================
// Crear respaldo
// =====================================================================

const LEEME = (fecha) => `RESPALDO DE LA APP DE TELAS
Creado: ${fecha}

Este archivo .zip contiene tus registros (respaldo.json) y tus fotografías (carpeta fotos).

Para restaurarlo: abre la app, entra a «Respaldos», toca «Elegir archivo» y selecciona este .zip
completo, sin descomprimirlo.

Guárdalo fuera del teléfono (Google Drive, correo o una computadora).
`;

/** Arma el archivo de respaldo. Devuelve { nombre, blob, fotos }. */
export async function armarRespaldo({ conFotos = true } = {}) {
  const { datos, meta, fotos } = await D.leerParaRespaldo();
  const ahora = new Date();
  const indice = [], archivos = [];
  for (const f of fotos) {
    const e = { id: f.id, fecha: f.fecha, tipo: f.tipo, ...(f.nombreArchivo ? { nombreArchivo: f.nombreArchivo } : {}) };
    if (conFotos) {
      const base = `fotos/${String(f.id).padStart(6, '0')}`;
      e.archivo = `${base}.${extension(f.blob.type)}`; e.mime = f.blob.type || '';
      archivos.push({ nombre: e.archivo, datos: f.blob });
      if (f.mini) { e.mini = `${base}_mini.${extension(f.mini.type)}`; e.mimeMini = f.mini.type || ''; archivos.push({ nombre: e.mini, datos: f.mini }); }
    }
    indice.push(e);
  }
  const respaldo = {
    app: 'inventario-textil', formato: L.VERSION_FORMATO, version: D.APP_VERSION, fecha: ahora.toISOString(),
    incluyeFotos: conFotos, fotosIndice: indice, datos, meta,
  };
  archivos.unshift({ nombre: 'respaldo.json', datos: JSON.stringify(respaldo) }, { nombre: 'LEEME.txt', datos: LEEME(ahora.toLocaleString('es-MX')) });
  return { nombre: `respaldo-telas_${sello(ahora)}${conFotos ? '' : '_sin-fotos'}.zip`, blob: await zipDeBlobs(archivos), fotos: conFotos ? indice.length : 0 };
}

const archivoDe = (nombre, blob) => new File([blob], nombre, { type: blob.type });
/** Chrome no permite compartir cualquier tipo de archivo: se pregunta antes de ofrecerlo. */
function sePuedeCompartirZip() {
  try { return !!navigator.canShare?.({ files: [archivoDe('x.zip', new Blob(['x'], { type: 'application/zip' }))] }); } catch { return false; }
}

export async function respaldar({ conFotos = true, compartir = false } = {}) {
  toast('Preparando respaldo…', 'aviso');
  const r = await armarRespaldo({ conFotos });
  if (compartir) {
    try { await navigator.share({ files: [archivoDe(r.nombre, r.blob)], title: 'Respaldo de telas' }); } catch (e) {
      if (e?.name === 'AbortError') return false;
      descargar(r.nombre, r.blob);
      await aviso('No se pudo compartir', 'Se descargó el archivo. Adjúntalo desde la carpeta «Descargas» a Drive o al correo.');
    }
  } else descargar(r.nombre, r.blob);
  await D.marcarRespaldoHecho();
  await recargar();
  await aviso('Respaldo listo', [`${r.nombre} · ${megas(r.blob.size)}`, conFotos ? `Incluye ${r.fotos} foto(s).` : 'Sin fotos.', compartir ? 'Comprueba que llegó a su destino.' : 'Está en «Descargas». Súbelo a Drive o envíatelo por correo.']);
  return true;
}

/** La copia automática de los datos tal como estaban antes de actualizar, en el formato de la versión anterior. */
export async function descargarCopiaPrevia() {
  const c = await D.copiaAntesDeActualizar();
  if (!c) { await aviso('No hay copia previa', 'Este teléfono no venía de la versión anterior.'); return false; }
  const aDataUrl = (blob) => new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = () => rej(f.error); f.readAsDataURL(blob); });
  const fotos = [];
  for (const f of c.fotos) fotos.push({ id: f.id, tipo: f.tipo, fecha: f.fecha, dataUrl: await aDataUrl(f.blob) });
  const obj = { app: 'inventario-textil', formato: 1, version: '0.1.0-beta', fecha: c.fecha, datos: c.datos, meta: c.meta, fotos, incluyeFotos: true };
  descargar(`copia-antes-de-actualizar_${sello(new Date(c.fecha))}.json`, new Blob([JSON.stringify(obj)], { type: 'application/json' }));
  toast('Copia descargada');
  return true;
}

// =====================================================================
// Restaurar
// =====================================================================

/** Lee un respaldo (.zip nuevo o .json anterior) y devuelve { obj, fotos } sin tocar la base de datos. */
export async function leerArchivoRespaldo(archivo) {
  const cab = new Uint8Array(await archivo.slice(0, 4).arrayBuffer());
  const noValido = 'Ese archivo no es un respaldo de esta aplicación. Elige un .zip o un .json creado por ella.';
  if (cab[0] === 0x50 && cab[1] === 0x4b) {
    const zip = await leerZip(archivo);
    const principal = [...zip.keys()].find((n) => n === 'respaldo.json' || n.endsWith('/respaldo.json'));
    if (!principal) throw new Error(noValido);
    const raiz = principal.slice(0, -'respaldo.json'.length);
    let obj;
    try { obj = JSON.parse(new TextDecoder().decode(await zip.get(principal)())); } catch { throw new Error(DANADO); }
    const fotos = [];
    if (obj.incluyeFotos !== false) {
      for (const e of obj.fotosIndice || []) {
        const leer = async (nombre, tipo) => {
          const f = zip.get(raiz + nombre);
          if (!f) throw new Error(`Falta una fotografía dentro del respaldo (${nombre}).`);
          return new Blob([await f()], { type: tipo });
        };
        fotos.push({ id: e.id, tipo: e.tipo, fecha: e.fecha, ...(e.nombreArchivo ? { nombreArchivo: e.nombreArchivo } : {}), blob: await leer(e.archivo, e.mime), ...(e.mini ? { mini: await leer(e.mini, e.mimeMini) } : {}) });
      }
    }
    return { obj, fotos };
  }
  let obj;
  try { obj = JSON.parse(await archivo.text()); } catch { throw new Error(noValido); }
  const fotos = [];
  for (const f of obj?.fotos || []) {
    if (!f.dataUrl) continue;
    const blob = await (await fetch(f.dataUrl)).blob();
    fotos.push({ id: f.id, tipo: f.tipo, fecha: f.fecha, blob });
  }
  return { obj, fotos };
}

export async function restaurar(archivo) {
  let leido;
  try { leido = await leerArchivoRespaldo(archivo); } catch (e) { await aviso('No se puede restaurar', [e.message, 'No se cambió nada.']); return false; }
  const { obj, fotos } = leido;
  const v = L.validarRespaldo(obj);
  if (!v.ok) { await aviso('No se puede restaurar', [...v.errores, 'No se cambió nada.']); return false; }
  const c = v.conteos;
  const hayDatos = E.rollos.length || E.pedidos.length || E.muestras.length;
  const errores = v.integridad.filter((x) => x.nivel === 'error');
  const caja = (n, t) => `<div class="casilla dato-num"><b>${n}</b><span>${t}</span></div>`;
  const html = `<p>Creado el <b>${fechaHora(obj.fecha)}</b></p>
    <div class="casillas tres numeros">${caja(c.rollos, 'rollos')}${caja(c.pedidos, 'pedidos')}${caja(c.muestras, 'muestras')}${caja(c.movimientos, 'movimientos')}${caja(c.trazos, 'trazos')}${caja(obj.incluyeFotos === false ? '—' : fotos.length, 'fotos')}</div>
    ${obj.incluyeFotos === false ? `<div class="alerta a-aviso">${ico('alerta')}<div><strong>Respaldo sin fotos</strong><span>Solo se conservan las fotos de este teléfono que correspondan.</span></div></div>` : ''}
    ${errores.length ? `<div class="alerta a-peligro">${ico('alerta')}<div><strong>${errores.length} inconsistencia(s)</strong><span>${esc(errores[0].mensaje)}</span></div></div>` : ''}
    ${hayDatos ? `<div class="alerta a-peligro">${ico('alerta')}<div><strong>Se reemplaza lo que hay ahora</strong><span>${plural(E.rollos.length, 'rollo', 'rollos')} · ${plural(E.pedidos.length, 'pedido', 'pedidos')} · ${plural(E.muestras.length, 'muestra', 'muestras')}</span></div></div>
    <label class="interruptor"><input type="checkbox" id="resp-previo" checked><span>Antes, descargar un respaldo de lo actual</span></label>` : ''}`;
  const ok = await dialogo({ titulo: 'Restaurar respaldo', html, aceptar: 'Restaurar', peligro: !!hayDatos, leer: (el) => ({ ok: true, valor: { previo: !!$('#resp-previo', el)?.checked } }) });
  if (!ok) return false;
  if (ok.previo) {
    const r = await armarRespaldo({ conFotos: true });
    descargar(r.nombre.replace('respaldo-telas', 'antes-de-restaurar'), r.blob);
  }
  let r;
  try { r = await D.restaurarRespaldo(obj, fotos); } catch (e) { r = { ok: false, error: e.message }; }
  if (!r.ok) { await aviso('No se pudo restaurar', [r.error, 'Tus datos siguen como estaban.']); return false; }
  await recargar();
  await aviso('Respaldo restaurado', [`${plural(E.rollos.length, 'rollo', 'rollos')}, ${plural(E.pedidos.length, 'pedido', 'pedidos')}, ${plural(E.muestras.length, 'muestra', 'muestras')} y ${plural(r.fotos, 'foto', 'fotos')}.`]);
  irA('#/');
  return true;
}

// =====================================================================
// Pantalla «Respaldos»
// =====================================================================

export function diasDesde(iso) {
  if (!iso) return null;
  const a = new Date(iso), b = new Date();
  return Math.max(0, Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000));
}

ruta('/respaldos', 'mas', async () => {
  const alm = await D.estadoAlmacenamiento();
  const fotos = await D.resumenFotos();
  const d = diasDesde(E.ultimoRespaldo);
  const tono = d === null ? 'peligro' : d >= 7 ? 'aviso' : 'ok';
  const compartible = sePuedeCompartirZip();
  const html = `
    <div class="casillas tres numeros">
      <div class="casilla dato-num n-${tono}"><b>${d === null ? '—' : d === 0 ? 'HOY' : d}</b><span>${d === null ? 'sin respaldo' : d === 0 ? 'último respaldo' : d === 1 ? 'día sin respaldar' : 'días sin respaldar'}</span></div>
      <div class="casilla dato-num"><b>${fotos.cantidad}</b><span>fotos</span></div>
      <div class="casilla dato-num"><b>${megas(alm.usado ?? fotos.bytes)}</b><span>en uso</span></div>
    </div>
    <button type="button" class="btn ancho grande" id="b-resp">${ico('escudo')}Respaldar información</button>
    <div class="dos-col" style="margin-top:10px">
      ${compartible ? `<button type="button" class="btn cinta chico" id="b-compartir">${ico('compartir')}Compartir</button>` : ''}
      <button type="button" class="btn sec chico" id="b-ligero">Sin fotos</button>
      <button type="button" class="btn sec chico" id="b-excel">${ico('bajar')}Excel</button>
    </div>
    <div class="panel seccion pila-chica"><h2 class="tit">Restaurar</h2>
      <label class="btn sec ancho" for="arch-resp">Elegir archivo (.zip o .json)</label><input type="file" id="arch-resp" accept=".zip,.json,application/zip,application/json" hidden></div>
    ${E.hayCopiaPrevia ? `<div class="panel seccion pila-chica"><h2 class="tit">Antes de actualizar</h2><span class="sub">Copia exacta de tus datos de la versión anterior.</span><button type="button" class="btn sec ancho" id="b-previa">${ico('bajar')}Descargar esa copia</button></div>` : ''}
    <div class="panel seccion pila-chica"><h2 class="tit">Almacenamiento</h2>
      <dl class="datos"><div class="dato"><dt>Protegido por Chrome</dt><dd>${alm.persistente === null ? 'No se sabe' : alm.persistente ? 'Sí' : 'No'}</dd></div><div class="dato"><dt>Espacio permitido (aprox.)</dt><dd>${megas(alm.cuota)}</dd></div></dl>
      ${alm.persistente === false ? '<button type="button" class="btn sec ancho chico" id="b-persist">Pedir protección</button>' : ''}
      <details class="plegable"><summary>¿Dónde están mis datos?</summary>
        <ul class="lista-aviso"><li>Solo en Chrome de este teléfono, ligados a la dirección de la app. No hay nube ni sincronización.</li><li>Se pueden perder si borras los «datos de sitios», desinstalas Chrome, cambias de teléfono o el equipo se queda sin espacio.</li><li>La copia segura es el archivo .zip guardado fuera del teléfono.</li></ul></details>
    </div>`;
  return {
    titulo: 'Respaldos', atras: '#/mas', html,
    despues: (raiz) => {
      const al = (sel, fn) => { const b = $(sel, raiz); b?.addEventListener('click', () => ocupado(b, fn)); };
      al('#b-resp', async () => { if (await respaldar({ conFotos: true })) await refrescar(); });
      al('#b-compartir', async () => { if (await respaldar({ conFotos: true, compartir: true })) await refrescar(); });
      al('#b-ligero', async () => { if (await respaldar({ conFotos: false })) await refrescar(); });
      al('#b-excel', async () => {
        descargar(`telas_${sello()}.xlsx`, crearXlsx(tablasExportables(E)));
        toast('Excel descargado');
      });
      al('#b-previa', descargarCopiaPrevia);
      al('#b-persist', async () => { const ok = await D.pedirPersistencia(); toast(ok ? 'Chrome protegerá los datos' : 'Chrome no la concedió todavía (suele hacerlo al instalar la app)', ok ? 'ok' : 'aviso'); await refrescar(); });
      $('#arch-resp', raiz).addEventListener('change', async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await restaurar(f); });
    },
  };
});
