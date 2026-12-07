// muestras.js — Biblioteca de muestras: catálogo fotográfico de prendas y modelos.
// La fotografía real es siempre la referencia; las originales se guardan sin modificar.

import * as L from './logica.js';
import * as D from './db.js';
import { E, muestraPorId, pedidoPorId, pedidosDeMuestra, valoresUnicos, recargar } from './estado.js';
import { $, $$, esc, ico, fecha, badge, toast, confirmar, aviso, ocupado, dialogo, campo, areaTexto, datalist, val, montarDictado, campoFoto, montarFotos, prepararFoto, miniatura, pedirArchivo, cargarFotos, badgeEstado, copiarTexto } from './ui.js';
import { ruta, irA, refrescar } from './nucleo.js';
import { descargar } from './exportar.js';

const NOMBRE_VISTA = { frontal: 'Frontal', trasera: 'Trasera', extra: 'Adicional' };
export const NOMBRE_CLASE = { mejorada: 'Mejorada', ia: 'Generada con IA' };
const ORDEN_VISTA = { frontal: 0, trasera: 1, extra: 2 };

export const fotosOrdenadas = (x) => [...(x.fotos || [])].sort((a, b) => ORDEN_VISTA[a.vista] - ORDEN_VISTA[b.vista]);
export const fotoPortada = (x) => fotosOrdenadas(x)[0] || null;
export const tituloMuestra = (x) => x.nombre || x.modelo || x.patron || 'Muestra';
export const nombreArchivo = (t) => String(t || 'muestra').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'muestra';

export function miniMuestra(x, destino = '', nota = '') {
  const f = fotoPortada(x);
  const tag = destino ? 'a' : 'div';
  return `<${tag} class="mini-muestra" ${destino ? `href="${destino}"` : ''}><span class="foto-prev" ${f ? `data-mini="${f.trabajoId}"` : ''}>${f ? '' : ico('muestra')}</span><span class="mm-txt"><b>${esc(x.modelo || tituloMuestra(x))}</b><small>${esc([x.patron && `Patrón ${x.patron}`, x.color].filter(Boolean).join(' · '))}</small>${nota ? `<em>${esc(nota)}</em>` : ''}</span></${tag}>`;
}

/** Diálogo para escoger a mano qué muestra relacionar. Devuelve el id o null. */
export async function elegirMuestra(p) {
  const libres = E.muestras.filter((x) => !(p.muestraIds || []).includes(x.id));
  if (!libres.length) {
    if (await confirmar(E.muestras.length ? 'Ya están todas relacionadas' : 'Aún no hay muestras', ['¿Registrar una muestra nueva?'], { aceptar: 'Registrar muestra' })) irA(`#/muestra/nueva?pedido=${p.id}`);
    return null;
  }
  const por = new Map(L.coincidenciasMuestra(libres, p.patron, p.modelo).map((c) => [c.muestra.id, c.por]));
  const orden = [...libres].sort((a, b) => (por.get(b.id)?.length || 0) - (por.get(a.id)?.length || 0) || tituloMuestra(a).localeCompare(tituloMuestra(b), 'es'));
  const lista = (q) => {
    const r = L.buscar(orden, q, L.textoBuscableMuestra);
    return r.length ? r.map((x) => `<label class="elegir-muestra"><input type="radio" name="muestra" value="${x.id}"><div>${miniMuestra(x, '', por.has(x.id) ? `Mismo ${por.get(x.id).join(' y ')}` : '')}</div></label>`).join('') : '<p class="sub">Sin resultados.</p>';
  };
  return dialogo({
    titulo: 'Relacionar muestra',
    html: `${campo({ id: 'q-muestra', etiqueta: 'Buscar', extra: 'type="search"' })}<div id="lista-elegir" class="lista-elegir">${lista('')}</div>`,
    aceptar: 'Elegir',
    montar: (el) => {
      cargarFotos(el);
      $('#q-muestra', el).addEventListener('input', (e) => { $('#lista-elegir', el).innerHTML = lista(e.target.value); cargarFotos(el); });
    },
    leer: (el) => { const v = $('input[name=muestra]:checked', el); return v ? { ok: true, valor: Number(v.value) } : { ok: false, error: 'Elige una muestra.' }; },
  });
}

export async function relacionarConConfirmacion(p, x) {
  if (!x) return false;
  const distinto = !L.coincidenciasMuestra([x], p.patron, p.modelo).length;
  if (!(await confirmar('Relacionar muestra', [`«${tituloMuestra(x)}» con el pedido ${p.folio}.`, ...(distinto ? ['Ojo: su patrón y modelo no son iguales a los del pedido.'] : [])], { aceptar: 'Relacionar' }))) return false;
  const r = await D.relacionarMuestra(p.id, x.id, true);
  if (!r.ok) { await aviso('No se pudo relacionar', r.error); return false; }
  toast('Muestra relacionada');
  await recargar();
  return true;
}

// =====================================================================
// Catálogo
// =====================================================================

let consulta = '';

function casillaMuestra(x) {
  const f = fotoPortada(x);
  const n = pedidosDeMuestra(x.id).length;
  return `<a class="casilla muestra" href="#/muestra/${x.id}"><span class="foto-prev portada" ${f ? `data-mini="${f.trabajoId}"` : ''}>${f ? '' : ico('muestra')}</span><b class="cas-titulo">${esc(x.modelo || tituloMuestra(x))}</b><span class="cas-sub">${esc(x.patron ? `Patrón ${x.patron}` : ' ')}</span><span class="badges">${n ? badge(`${n} pedido${n > 1 ? 's' : ''}`, 'info') : ''}${x.esDemo ? badge('Prueba', 'info') : ''}</span></a>`;
}

function catalogo() {
  if (!E.muestras.length) return `<div class="panel vacio">${ico('muestra', 'sello')}<p><strong>Sin muestras todavía.</strong></p><a class="btn" href="#/muestra/nueva">${ico('mas2')}Nueva muestra</a></div>`;
  const r = L.buscar([...E.muestras].sort((a, b) => String(b.creado).localeCompare(String(a.creado))), consulta, L.textoBuscableMuestra);
  return r.length ? `<div class="casillas">${r.map(casillaMuestra).join('')}</div>` : '<div class="panel vacio"><p>Sin resultados.</p></div>';
}

ruta('/muestras', 'mas', async () => ({
  titulo: 'Muestras', atras: '#/mas', acciones: `<a class="btn" href="#/muestra/nueva">${ico('mas2')}Nueva</a>`,
  html: `<div class="buscador"><div class="campo-busca">${ico('buscar')}<input id="buscar-muestra" type="search" inputmode="search" placeholder="Patrón, modelo, nombre, tela, color" value="${esc(consulta)}" autocomplete="off" aria-label="Buscar muestras"></div></div><div id="catalogo">${catalogo()}</div>`,
  despues: (raiz) => {
    cargarFotos(raiz);
    $('#buscar-muestra', raiz).addEventListener('input', (e) => { consulta = e.target.value; $('#catalogo', raiz).innerHTML = catalogo(); cargarFotos(raiz); });
  },
}));

// =====================================================================
// Registrar / editar
// =====================================================================

/** La original se copia tal cual (sin recomprimir) y aparte se hace una copia ligera para mostrar. */
async function prepararMuestra(archivo) {
  const original = new File([await archivo.arrayBuffer()], archivo.name || 'foto.jpg', { type: archivo.type || 'image/jpeg' });
  return { original, trabajo: await prepararFoto(original, 1600, 0.82) };
}

const filaAccesorio = (v = '') => `<div class="con-boton" data-accesorio><input aria-label="Accesorio" value="${esc(v)}" placeholder="Cierre, botón, moño…" autocomplete="off"><button type="button" class="btn sec" data-quitar-fila aria-label="Quitar">×</button></div>`;
const filaMaterial = (m = {}) => `<div class="fila-material" data-material-extra><input aria-label="Material" data-n value="${esc(m.nombre || '')}" placeholder="Material" autocomplete="off"><input aria-label="Detalle" data-d value="${esc(m.detalle || '')}" placeholder="Detalle" autocomplete="off"><button type="button" class="btn sec" data-quitar-fila aria-label="Quitar">×</button></div>`;

function formulario(x, pre) {
  const f = x || { fechaRegistro: L.hoyISO(), accesorios: [], materiales: [], ...pre };
  const actual = (vista) => (x ? (x.fotos || []).find((y) => y.vista === vista)?.trabajoId : null);
  return `<form class="formulario" id="form-muestra" novalidate>
    <div class="grupo-form"><h2>Fotos</h2>
      ${campoFoto('frontal', 'Frontal', actual('frontal'))}
      ${campoFoto('trasera', 'Trasera', actual('trasera'))}
      <div><strong>Adicionales</strong><div class="tira" id="extras"></div><button type="button" class="btn sec chico" id="b-extras">${ico('galeria')}Agregar fotos</button></div>
      <p class="chico-txt">${x ? 'Una foto nueva no borra la anterior.' : 'La original se guarda sin cambios.'}</p>
    </div>
    <div class="grupo-form"><h2>Datos</h2>
      <div class="dos-col">${campo({ id: 'modelo', etiqueta: 'Modelo', valor: f.modelo, lista: 'dl-mod' })}${campo({ id: 'patron', etiqueta: 'Patrón', valor: f.patron, lista: 'dl-pat' })}</div>
      ${campo({ id: 'nombre', etiqueta: 'Nombre (opcional)', valor: f.nombre })}
      ${campo({ id: 'descripcion', etiqueta: 'Descripción', valor: f.descripcion })}
      ${campo({ id: 'fechaRegistro', etiqueta: 'Fecha de registro', tipo: 'date', valor: f.fechaRegistro })}
      ${areaTexto({ id: 'observaciones', etiqueta: 'Observaciones', valor: f.observaciones, filas: 2 })}
    </div>
    <div class="grupo-form"><h2>Ficha técnica (interna)</h2>
      ${campo({ id: 'telaPrincipal', etiqueta: 'Tela principal', valor: f.telaPrincipal, lista: 'dl-telas' })}
      <div class="dos-col">${campo({ id: 'color', etiqueta: 'Color', valor: f.color, lista: 'dl-colores' })}${campo({ id: 'tono', etiqueta: 'Tono', valor: f.tono, lista: 'dl-tonos' })}</div>
      ${campo({ id: 'forro', etiqueta: 'Forro', valor: f.forro, lista: 'dl-forros' })}
      <div class="dos-col">${campo({ id: 'manga', etiqueta: 'Manga', valor: f.manga, lista: 'dl-manga' })}${campo({ id: 'cuello', etiqueta: 'Cuello', valor: f.cuello, lista: 'dl-cuello' })}</div>
      <div class="pila-chica"><span class="campo-et">Accesorios</span><div class="pila-chica" id="accesorios">${(f.accesorios || []).map(filaAccesorio).join('')}</div><button type="button" class="btn sec chico" id="b-accesorio">${ico('mas2')}Accesorio</button></div>
      <div class="pila-chica"><span class="campo-et">Materiales adicionales</span><div class="pila-chica" id="materiales">${(f.materiales || []).map(filaMaterial).join('')}</div><button type="button" class="btn sec chico" id="b-material">${ico('mas2')}Material</button></div>
      ${areaTexto({ id: 'obsConfeccion', etiqueta: 'Observaciones de confección', valor: f.obsConfeccion, filas: 3 })}
    </div>
    <button type="submit" class="btn ancho" id="guardar">${x ? 'Guardar cambios' : 'Guardar muestra'}</button>
  </form>
  ${datalist('dl-mod', [...E.muestras.map((y) => y.modelo), ...E.pedidos.map((y) => y.modelo)])}${datalist('dl-pat', [...E.muestras.map((y) => y.patron), ...E.pedidos.map((y) => y.patron)])}
  ${datalist('dl-telas', valoresUnicos('nombre'))}${datalist('dl-forros', ['Magali', ...E.muestras.map((y) => y.forro)])}${datalist('dl-colores', valoresUnicos('color'))}${datalist('dl-tonos', valoresUnicos('tono'))}
  ${datalist('dl-manga', ['Sin manga', 'Corta', 'Tres cuartos', 'Larga', 'Globo', 'Campana', ...E.muestras.map((y) => y.manga)])}${datalist('dl-cuello', ['Redondo', 'En V', 'Camisero', 'Alto', 'Halter', 'Cuadrado', ...E.muestras.map((y) => y.cuello)])}`;
}

function pantallaFormulario(x, pedido) {
  const pre = pedido ? { modelo: pedido.modelo, patron: pedido.patron, descripcion: pedido.descripcion, telaPrincipal: pedido.telaPrincipal?.nombre, color: pedido.telaPrincipal?.color, tono: pedido.telaPrincipal?.tono, forro: pedido.forro?.nombre } : {};
  return {
    titulo: x ? 'Editar muestra' : 'Nueva muestra', atras: x ? `#/muestra/${x.id}` : pedido ? `#/pedido/${pedido.id}` : '#/muestras',
    html: formulario(x, pre),
    despues: (raiz) => {
      cargarFotos(raiz); montarDictado(raiz);
      const fotos = montarFotos(raiz, { procesar: prepararMuestra });
      const extras = [];
      const pintarExtras = () => { $('#extras', raiz).innerHTML = extras.map((e, i) => `<span class="tira-item"><img alt="Foto adicional ${i + 1}" src="${URL.createObjectURL(e.trabajo.mini)}"><button type="button" data-quitar-extra="${i}" aria-label="Quitar">×</button></span>`).join(''); };
      $('#b-extras', raiz).addEventListener('click', async () => {
        for (const a of await pedirArchivo({ varios: true })) {
          try { extras.push(await prepararMuestra(a)); pintarExtras(); } catch (e) { console.error(e); toast('Una foto no se pudo leer.', 'error'); }
        }
      });
      $('#b-accesorio', raiz).addEventListener('click', () => { $('#accesorios', raiz).insertAdjacentHTML('beforeend', filaAccesorio()); $('#accesorios', raiz).lastElementChild.querySelector('input').focus(); });
      $('#b-material', raiz).addEventListener('click', () => { $('#materiales', raiz).insertAdjacentHTML('beforeend', filaMaterial()); $('#materiales', raiz).lastElementChild.querySelector('input').focus(); });
      raiz.addEventListener('click', (e) => {
        const q = e.target.closest('[data-quitar-fila]'); if (q) q.parentElement.remove();
        const x2 = e.target.closest('[data-quitar-extra]'); if (x2) { extras.splice(Number(x2.dataset.quitarExtra), 1); pintarExtras(); }
      });
      $('#form-muestra', raiz).addEventListener('submit', async (e) => {
        e.preventDefault();
        await ocupado($('#guardar', raiz), async () => {
          const datos = { id: x?.id };
          for (const c of ['modelo', 'patron', 'nombre', 'descripcion', 'fechaRegistro', 'observaciones', 'telaPrincipal', 'color', 'tono', 'forro', 'manga', 'cuello', 'obsConfeccion']) datos[c] = val(raiz, c);
          datos.accesorios = $$('[data-accesorio] input', raiz).map((i) => i.value);
          datos.materiales = $$('[data-material-extra]', raiz).map((f) => ({ nombre: $('[data-n]', f).value, detalle: $('[data-d]', f).value }));
          if (!datos.modelo && !datos.patron) { await aviso('Falta el modelo', 'Escribe al menos el modelo o el patrón.'); return; }
          const nuevas = [fotos.frontal && { vista: 'frontal', ...fotos.frontal }, fotos.trasera && { vista: 'trasera', ...fotos.trasera }, ...extras.map((y) => ({ vista: 'extra', ...y }))].filter(Boolean);
          if (!x && !nuevas.length && !(await confirmar('Sin fotografías', ['¿Guardar la muestra sin fotos? Puedes agregarlas después.'], { aceptar: 'Guardar sin fotos' }))) return;
          let r;
          try { r = await D.guardarMuestra(datos, nuevas); } catch (err) {
            if (err?.name === 'QuotaExceededError') { await aviso('Sin espacio', 'El teléfono no dejó guardar las fotos. Libera espacio, haz un respaldo e intenta de nuevo.'); return; }
            throw err;
          }
          if (!r.ok) { await aviso('No se pudo guardar', r.error); return; }
          await recargar(); D.pedirPersistencia();
          toast(x ? 'Cambios guardados' : 'Muestra guardada');
          if (pedido && !x) { await relacionarConConfirmacion(pedido, muestraPorId(r.id)); irA(`#/pedido/${pedido.id}`); return; }
          irA(`#/muestra/${r.id}`);
        });
      });
    },
  };
}

const sinMuestra = () => ({ titulo: 'Muestra no encontrada', atras: '#/muestras', html: '<div class="panel vacio"><p>Esa muestra ya no existe.</p><a class="btn" href="#/muestras">Ver muestras</a></div>' });

ruta('/muestra/nueva', 'mas', async (_, q) => pantallaFormulario(null, q.get('pedido') ? pedidoPorId(q.get('pedido')) : null));
ruta('/muestra/:id/editar', 'mas', async ({ id }) => { const x = muestraPorId(id); return x ? pantallaFormulario(x, null) : sinMuestra(); });

// =====================================================================
// Ficha
// =====================================================================

async function verImagen(fotoId, titulo, archivo, { esIA = false, borrar = null } = {}) {
  const u = await D.urlFoto(fotoId);
  if (!u) return;
  const blob = await D.blobFoto(fotoId);
  const ext = blob?.type === 'image/png' ? 'png' : blob?.type === 'image/webp' ? 'webp' : 'jpg';
  await dialogo({
    titulo, aceptar: 'Cerrar', soloAviso: true,
    html: `${esIA ? '<div class="alerta a-aviso"><div><strong>Imagen generada con IA</strong><span>No es la prenda real. No usar como referencia de producción.</span></div></div>' : ''}<img src="${u}" alt="${esc(titulo)}" class="imagen-grande">
      <button type="button" class="btn ancho" id="v-bajar">${ico('bajar')}Bajar al teléfono</button>${borrar ? `<button type="button" class="btn peligro-suave ancho" id="v-borrar">${ico('basura')}Borrar</button>` : ''}`,
    montar: (el) => {
      $('#v-bajar', el).addEventListener('click', () => { descargar(`${archivo}.${ext}`, blob); toast('Imagen descargada'); });
      $('#v-borrar', el)?.addEventListener('click', async () => { $('[data-x=aceptar]', el).click(); await borrar(); });
    },
  });
}

const textoInstruccionesIA = (x) => [
  'Usa la fotografía adjunta de la prenda como referencia exacta.',
  'Genera una imagen realista de una modelo adulta vistiendo ESTA prenda, de cuerpo completo y sobre fondo claro y liso.',
  `Conserva sin cambios el diseño, la forma, el largo, la manga${x.manga ? ` (${x.manga})` : ''}, el cuello${x.cuello ? ` (${x.cuello})` : ''}, los colores, el estampado, las costuras, los accesorios y todos los detalles visibles.`,
  'No agregues, quites ni inventes elementos. No pongas texto ni logotipos.',
].join(' ');

async function opcionIA(x, f) {
  const nombre = nombreArchivo(`${x.modelo || x.patron}-${NOMBRE_VISTA[f.vista]}`);
  let importada = null;
  await dialogo({
    titulo: 'Modelo con IA (opcional)', aceptar: 'Cerrar', soloAviso: true,
    html: `<div class="alerta a-aviso">${ico('alerta')}<div><strong>Generación desactivada en esta app</strong><span>Hacerlo desde aquí requiere un servidor y un servicio de IA, normalmente de pago. No se hace ninguna llamada ni cargo.</span></div></div>
      <p><b>Gratis, por tu cuenta:</b></p>
      <ol class="lista-aviso"><li>Baja la foto original.</li><li>Ábrela en una app de IA que tengas con plan gratuito (sus límites y condiciones cambian; la foto saldrá de tu teléfono).</li><li>Pega las instrucciones.</li><li>Importa aquí el resultado.</li></ol>
      <button type="button" class="btn sec ancho" id="ia-bajar">${ico('bajar')}1. Bajar foto original</button>
      <button type="button" class="btn sec ancho" id="ia-copiar">${ico('copiar')}2. Copiar instrucciones</button>
      <button type="button" class="btn ancho" id="ia-importar">${ico('galeria')}3. Importar imagen generada</button>
      <p class="chico-txt">Quedará marcada «Generada con IA». La foto real no se toca.</p>`,
    montar: (el) => {
      $('#ia-bajar', el).addEventListener('click', async () => { const b = await D.blobFoto(f.originalId); if (b) { descargar(`${nombre}-original.${b.type === 'image/png' ? 'png' : 'jpg'}`, b); toast('Foto descargada'); } });
      $('#ia-copiar', el).addEventListener('click', () => copiarTexto(textoInstruccionesIA(x)));
      $('#ia-importar', el).addEventListener('click', async () => {
        const [a] = await pedirArchivo();
        if (!a) return;
        importada = a;
        $('[data-x=aceptar]', el).click();
      });
    },
  });
  if (!importada) return;
  try {
    const r = await D.agregarVersion(x.id, f.clave, { clase: 'ia', foto: await prepararFoto(importada, 2800, 0.92) });
    if (!r.ok) { await aviso('No se pudo importar', r.error); return; }
    toast('Imagen importada y marcada como IA'); await refrescar();
  } catch (e) { console.error(e); toast('No se pudo leer esa imagen.', 'error'); }
}

function tarjetaFoto(x, f) {
  return `<div class="foto-muestra"><button type="button" class="foto-prev grande" data-mini="${f.trabajoId}" data-original="${f.clave}" aria-label="Ver foto original ${NOMBRE_VISTA[f.vista]}"></button>
    <b>${NOMBRE_VISTA[f.vista]}</b>
    <div class="fila-iconos"><button type="button" class="btn sec chico" data-original="${f.clave}">Original</button><a class="btn chico" href="#/muestra/${x.id}/mejorar/${f.clave}">Mejorar</a><button type="button" class="btn sec chico" data-ia="${f.clave}">IA</button><button type="button" class="btn peligro-suave chico icono" data-borrar-foto="${f.clave}" aria-label="Borrar foto">${ico('basura')}</button></div>
    ${f.versiones?.length ? `<div class="tira">${f.versiones.map((v) => `<button type="button" class="tira-item" data-version="${f.clave}:${v.clave}"><span class="foto-prev" data-mini="${v.fotoId}"></span><em class="${v.clase === 'ia' ? 'es-ia' : ''}">${v.clase === 'ia' ? 'IA' : 'Mejorada'}</em></button>`).join('')}</div>` : ''}</div>`;
}

const dato = (t, v, ancho = false) => (v ? `<div class="dato ${ancho ? 'ancho' : ''}"><dt>${t}</dt><dd>${esc(v)}</dd></div>` : '');

ruta('/muestra/:id', 'mas', async ({ id }) => {
  const x = muestraPorId(id);
  if (!x) return sinMuestra();
  const ligados = pedidosDeMuestra(x.id);
  const candidatos = E.pedidos.filter((p) => !(p.muestraIds || []).includes(x.id) && L.coincidenciasMuestra([x], p.patron, p.modelo).length);
  const fotos = fotosOrdenadas(x);
  const html = `
    <div class="panel expediente"><h2>${esc(x.modelo || tituloMuestra(x))}</h2><div class="sub">${esc([x.patron && `Patrón ${x.patron}`, x.nombre].filter(Boolean).join(' · '))}</div>${x.esDemo ? `<div class="badges">${badge('Dato de prueba', 'info')}</div>` : ''}</div>
    <a class="btn cinta ancho seccion" href="#/muestra/${x.id}/imprimir">${ico('imprimir')}Crear imagen para imprimir</a>
    <div class="seccion"><h2>Fotos<button type="button" class="enlace" id="b-mas-fotos">Agregar</button></h2>
      ${fotos.length ? `<div class="fotos-muestra">${fotos.map((f) => tarjetaFoto(x, f)).join('')}</div>` : '<div class="panel vacio chico"><p>Sin fotos.</p></div>'}</div>
    ${x.composiciones?.length ? `<div class="seccion"><h2>Imágenes para imprimir</h2><div class="tira grande">${[...x.composiciones].reverse().map((c) => `<button type="button" class="tira-item" data-comp="${c.clave}"><span class="foto-prev carta" data-mini="${c.fotoId}"></span><em class="${c.esIA ? 'es-ia' : ''}">${fecha(c.fecha)}${c.esIA ? ' · IA' : ''}</em></button>`).join('')}</div></div>` : ''}
    <div class="panel seccion"><h2 class="tit">Ficha técnica</h2><dl class="datos">
      ${dato('Tela principal', x.telaPrincipal)}${dato('Color', x.color)}${dato('Tono', x.tono)}${dato('Forro', x.forro)}${dato('Manga', x.manga)}${dato('Cuello', x.cuello)}
      ${dato('Accesorios', x.accesorios?.join(', '), true)}${dato('Materiales adicionales', x.materiales?.map((m) => [m.nombre, m.detalle].filter(Boolean).join(': ')).join(' · '), true)}${dato('Confección', x.obsConfeccion, true)}
      ${dato('Descripción', x.descripcion, true)}${dato('Observaciones', x.observaciones, true)}${dato('Registrada', fecha(x.fechaRegistro))}
    </dl></div>
    <div class="seccion"><h2>Pedidos relacionados (${ligados.length})</h2>${ligados.length ? `<div class="lista">${ligados.map((p) => `<a class="item sin-foto" href="#/pedido/${p.id}"><div class="item-cuerpo"><div class="item-titulo"><b class="folio">${esc(p.folio)}</b>${badgeEstado(p.estado)}</div><div class="sub">${esc([p.modelo, p.patron].filter(Boolean).join(' · '))} · ${L.totalPedido(p)} pzs · ${fecha(p.fechaEntrega)}</div></div></a>`).join('')}</div>` : '<div class="panel vacio chico"><p>Ninguno todavía.</p></div>'}
      ${candidatos.length ? `<p class="chico-txt" style="margin:10px 2px 6px">Coinciden en patrón o modelo. Tú decides:</p><div class="pila-chica">${candidatos.map((p) => `<div class="con-boton"><a class="item sin-foto" href="#/pedido/${p.id}"><div class="item-cuerpo"><b class="folio">${esc(p.folio)}</b><span class="sub">${esc([p.modelo, p.patron].filter(Boolean).join(' · '))}</span></div></a><button type="button" class="btn sec" data-ligar-pedido="${p.id}">Relacionar</button></div>`).join('')}</div>` : ''}</div>
    <div class="fila dos seccion"><a class="btn sec" href="#/muestra/${x.id}/editar">${ico('editar')}Editar</a><button type="button" class="btn peligro-suave" id="b-borrar">${ico('basura')}Borrar</button></div>`;

  return {
    titulo: 'Muestra', atras: '#/muestras', html,
    despues: (raiz) => {
      cargarFotos(raiz);
      const foto = (clave) => x.fotos.find((f) => f.clave === clave);
      const borrarCon = (titulo, texto, fn) => async () => {
        if (!(await confirmar(titulo, texto, { aceptar: 'Borrar', peligro: true }))) return;
        const r = await fn();
        if (!r.ok) { await aviso('No se pudo borrar', r.error); return; }
        toast('Borrado'); await refrescar();
      };
      raiz.addEventListener('click', async (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        const d = b.dataset;
        if (d.original) { const f = foto(d.original); await verImagen(f.originalId, `Original · ${NOMBRE_VISTA[f.vista]}`, nombreArchivo(`${x.modelo || x.patron}-${NOMBRE_VISTA[f.vista]}-original`)); }
        else if (d.ia) await opcionIA(x, foto(d.ia));
        else if (d.borrarFoto) await borrarCon('Borrar foto', ['Se borran la original y sus versiones. No se puede deshacer.'], () => D.eliminarFotoMuestra(x.id, d.borrarFoto))();
        else if (d.version) {
          const [cf, cv] = d.version.split(':'); const f = foto(cf); const v = f.versiones.find((y) => y.clave === cv);
          await verImagen(v.fotoId, `${NOMBRE_CLASE[v.clase]} · ${NOMBRE_VISTA[f.vista]}`, nombreArchivo(`${x.modelo || x.patron}-${NOMBRE_VISTA[f.vista]}-${v.clase}`), { esIA: v.clase === 'ia', borrar: borrarCon('Borrar versión', ['La foto original se conserva.'], () => D.eliminarVersion(x.id, cf, cv)) });
        } else if (d.comp) {
          const c = x.composiciones.find((y) => y.clave === d.comp);
          await verImagen(c.fotoId, 'Imagen para imprimir', nombreArchivo(`imprimir-${x.modelo || x.patron}`), { esIA: c.esIA, borrar: borrarCon('Borrar imagen', ['Las fotos de la muestra se conservan.'], () => D.eliminarComposicion(x.id, d.comp)) });
        } else if (d.ligarPedido) { if (await relacionarConConfirmacion(pedidoPorId(d.ligarPedido), x)) await refrescar(); }
      });
      $('#b-mas-fotos', raiz).addEventListener('click', async () => {
        const archivos = await pedirArchivo({ varios: true });
        if (!archivos.length) return;
        try {
          const nuevas = [];
          for (const a of archivos) nuevas.push({ vista: 'extra', ...(await prepararMuestra(a)) });
          if (!x.fotos?.some((f) => f.vista === 'frontal')) nuevas[0].vista = 'frontal';
          const r = await D.guardarMuestra({ ...x }, nuevas);
          if (!r.ok) { await aviso('No se pudo guardar', r.error); return; }
          toast(`${nuevas.length} foto(s) agregada(s)`); await refrescar();
        } catch (e) { console.error(e); toast('No se pudieron guardar las fotos.', 'error'); }
      });
      $('#b-borrar', raiz).addEventListener('click', async () => {
        if (!(await confirmar('Borrar muestra', [`Se borra «${tituloMuestra(x)}» con todas sus fotos e imágenes.`, 'No se puede deshacer. Haz un respaldo si tienes duda.'], { aceptar: 'Borrar muestra', peligro: true }))) return;
        const r = await D.eliminarMuestra(x.id);
        if (!r.ok) { await aviso('No se pudo borrar', r.error); return; }
        await recargar(); toast('Muestra borrada'); irA('#/muestras');
      });
    },
  };
});
