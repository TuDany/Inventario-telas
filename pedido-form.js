// pedido-form.js — Nuevo pedido (foto, galería, a mano o texto pegado) y edición.
// Nada se guarda ni recibe folio hasta presionar «Confirmar pedido».

import * as L from './logica.js';
import * as D from './db.js';
import { E, pedidoPorId, valoresUnicos, muestraPorId, recargar } from './estado.js';
import { $, $$, esc, ico, fecha, badge, toast, confirmar, aviso, ocupado, dialogo, campo, selector, areaTexto, datalist, val, montarDictado, pedirArchivo, miniatura, verFoto, copiarTexto } from './ui.js';
import { ruta, irA, pintar } from './nucleo.js';
import { qrSvg } from './qr.js';
import { urlPedido } from './etiquetas.js';
import { leerFoto } from './ocr.js';
import { interpretarHoja, interpretarTexto, aDatosPedido } from './hoja.js';
import { abrirQR } from './pedidos.js';
import { miniMuestra } from './muestras.js';
import { sinPedido } from './trazos.js';

const CLAVE_SESION = 'telas-borrador-pedido';
const k = (t) => L.normalizar(t);
const SERIES = [['36–44', ['36', '38', '40', '42', '44']], ['28–36', ['28', '30', '32', '34', '36']], ['5–15', ['5', '7', '9', '11', '13', '15']], ['CH–XG', ['CH', 'M', 'G', 'XG']], ['S–XL', ['S', 'M', 'L', 'XL']], ['Unitalla', ['UNITALLA']]];
const NOMBRES = { patron: 'Patrón', modelo: 'Modelo', maquilero: 'Maquilero', descripcion: 'Descripción', fechaEntrega: 'Fecha de entrega' };

// ---------- Modelo del formulario ----------

const renglonVacio = (previo = null) => ({ tela: previo?.tela || '', color: '', tono: '', cliente: '', cant: {}, estados: {}, celdas: {}, leidos: {}, avisos: [] });

const formVacio = () => ({
  patron: '', modelo: '', maquilero: '', descripcion: '', fechaRecepcion: L.hoyISO(), fechaEntrega: '', prioridad: 'normal', estado: 'recibido',
  aprobMuestra: 'no_aplica', aprobGraduacion: 'no_aplica', observaciones: '', tallas: [], renglones: [renglonVacio()], materiales: [], muestraIds: [],
  porConfirmar: [], estados: {}, leidos: {}, totalHoja: null, textoLeido: '', origen: 'manual', nota: '', esDemo: false,
});

function formDePedido(p) {
  const tallas = L.tallasAgregadas(p.renglones).map((t) => t.talla);
  return {
    ...formVacio(), id: p.id, folio: p.folio, patron: p.patron || '', modelo: p.modelo || '', maquilero: p.maquilero || '', descripcion: p.descripcion || '',
    fechaRecepcion: p.fechaRecepcion || '', fechaEntrega: p.fechaEntrega || '', prioridad: p.prioridad || 'normal', estado: p.estado,
    aprobMuestra: p.aprobMuestra || 'no_aplica', aprobGraduacion: p.aprobGraduacion || 'no_aplica', observaciones: p.observaciones || '', tallas,
    renglones: p.renglones?.length ? p.renglones.map((r) => ({ ...renglonVacio(), tela: r.tela, color: r.color, tono: r.tono, cliente: r.cliente, cant: Object.fromEntries(r.tallas.map((t) => [k(t.talla), t.piezas])) })) : [renglonVacio()],
    materiales: (p.materiales || []).map((x) => ({ ...x })), muestraIds: [...(p.muestraIds || [])], porConfirmar: [...(p.porConfirmar || [])], esDemo: !!p.esDemo,
  };
}

/** Pasa lo leído (foto o texto) al formulario. Lo ilegible queda vacío y marcado. */
export function formDeLectura(res, extra = {}) {
  const d = aDatosPedido(res);
  const f = { ...formVacio(), ...extra };
  for (const c of Object.keys(NOMBRES)) f[c] = d[c] || '';
  f.estados = d.estados; f.leidos = d.leidos; f.totalHoja = d.totalHoja;
  const tallas = new Map(d.tallas.map((t) => [k(t), t]));
  f.renglones = d.renglones.map((r) => {
    const x = { ...renglonVacio(), tela: r.tela, color: r.color, cliente: r.cliente, estados: r.estados, avisos: r.avisos };
    for (const t of r.tallas) {
      if (!tallas.has(k(t.talla))) tallas.set(k(t.talla), t.talla);
      x.cant[k(t.talla)] = t.estado === 'pendiente' ? '' : t.piezas;
      x.celdas[k(t.talla)] = t.estado;
    }
    return x;
  });
  f.tallas = L.ordenarTallas([...tallas.values()]);
  if (!f.renglones.length) f.renglones = [renglonVacio()];
  const nada = !d.renglones.length && !Object.keys(NOMBRES).some((c) => d[c]);
  if (nada) { f.nota = 'No reconocí los datos. Captura a mano mirando la foto.'; f.estados = {}; }
  return f;
}

const aRenglones = (f) => f.renglones.map((r) => ({ tela: r.tela, color: r.color, tono: r.tono, cliente: r.cliente, tallas: f.tallas.map((t) => ({ talla: t, piezas: Number(r.cant[k(t)]) || 0 })) }));
const totalFila = (f, r) => f.tallas.reduce((s, t) => s + (Number(r.cant[k(t)]) || 0), 0);
const totalForm = (f) => f.renglones.reduce((s, r) => s + totalFila(f, r), 0);
const filaUsada = (f, r) => r.tela || r.color || r.tono || r.cliente || totalFila(f, r) > 0;

/** Lo que sigue sin confirmarse. */
export function pendientesDe(f) {
  const out = [];
  for (const [c, nombre] of Object.entries(NOMBRES)) if (f.estados[c] === 'pendiente' && !String(f[c]).trim()) out.push(nombre);
  f.renglones.forEach((r, i) => {
    if (r.estados.tela === 'pendiente' && !r.tela.trim()) out.push(`Renglón ${i + 1}: tela`);
    if (r.estados.color === 'pendiente' && !r.color.trim()) out.push(`Renglón ${i + 1}: color`);
    if (r.estados.cliente === 'pendiente' && !r.cliente.trim()) out.push(`Renglón ${i + 1}: cliente`);
    for (const t of f.tallas) if (r.celdas[k(t)] === 'pendiente' && String(r.cant[k(t)] ?? '') === '') out.push(`Renglón ${i + 1}: cantidad talla ${t}`);
  });
  return [...new Set([...out, ...f.porConfirmar])];
}
const marcadosRevisar = (f) => Object.values(f.estados).filter((e) => e === 'revisar').length + f.renglones.reduce((s, r) => s + Object.values(r.estados).filter((e) => e === 'revisar').length + Object.values(r.celdas).filter((e) => e === 'revisar').length, 0);

// ---------- Borrador (sobrevive a que Chrome recargue la página) ----------

let borrador = null;   // formulario nuevo en captura
let foto = null;       // { blob, mini }
let lectura = null;    // { texto, avance } mientras se lee

function guardarSesion() {
  try { if (borrador) sessionStorage.setItem(CLAVE_SESION, JSON.stringify(borrador)); else sessionStorage.removeItem(CLAVE_SESION); } catch { /* sin almacenamiento de sesión */ }
}
function recuperarSesion() {
  if (borrador) return;
  try {
    const t = sessionStorage.getItem(CLAVE_SESION);
    if (!t) return;
    borrador = { ...formVacio(), ...JSON.parse(t) };
    if (borrador.tuvoFoto) borrador.nota = 'Se recargó la app: vuelve a poner la foto de la hoja.';
    borrador.tuvoFoto = false;
  } catch { borrador = null; }
}
function descartar() { borrador = null; foto = null; lectura = null; guardarSesion(); }

async function copiaDe(archivo) {
  // Se copia a memoria: en Android el archivo elegido puede dejar de poder leerse más tarde.
  return { blob: new Blob([await archivo.arrayBuffer()], { type: archivo.type || 'image/jpeg' }), mini: await miniatura(archivo) };
}

const enRevision = () => location.hash.startsWith('#/pedido/revisar');

async function iniciarConFoto(camara) {
  const [archivo] = await pedirArchivo({ camara });
  if (!archivo) return;
  if (borrador && !(await confirmar('Ya hay una captura sin confirmar', ['¿Descartarla y empezar con esta foto?'], { aceptar: 'Descartar y seguir' }))) return;
  let nueva;
  try { nueva = await copiaDe(archivo); } catch (e) { console.error(e); await aviso('No se pudo abrir la foto', 'Intenta tomarla de nuevo.'); return; }
  descartar();
  borrador = { ...formVacio(), origen: 'foto', tuvoFoto: true };
  foto = nueva;
  guardarSesion();
  leer();
}

async function leer() {
  const miFoto = foto;
  const mia = { texto: 'Preparando…', avance: 0.02 };
  lectura = mia;
  irA('#/pedido/revisar');
  try {
    const r = await leerFoto(miFoto.blob, (texto, avance) => {
      mia.texto = texto; mia.avance = avance;
      const t = document.getElementById('ocr-texto'), b = document.getElementById('ocr-barra');
      if (t && lectura === mia) { t.textContent = texto; b.style.width = `${Math.round(avance * 100)}%`; }
    });
    if (lectura !== mia) return;   // se canceló
    borrador = formDeLectura(interpretarHoja(r.palabras), { origen: 'foto', textoLeido: r.texto, tuvoFoto: true });
  } catch (e) {
    console.error(e);
    if (lectura !== mia) return;
    borrador = { ...formVacio(), origen: 'foto', tuvoFoto: true, nota: e?.message || 'No se pudo leer la foto. Captura a mano.' };
  }
  lectura = null;
  guardarSesion();
  if (enRevision()) pintar();
  else toast('La hoja ya se leyó. Está en «Nuevo pedido».');
}

async function iniciarConTexto() {
  const texto = await dialogo({
    titulo: 'Pegar texto de la hoja',
    html: `<p class="sub">Abre la foto en Google Lens, copia el texto y pégalo aquí.</p>${areaTexto({ id: 'pegado', etiqueta: 'Texto', filas: 8, dictado: false })}`,
    aceptar: 'Interpretar',
    leer: (el) => (val(el, 'pegado') ? { ok: true, valor: val(el, 'pegado') } : { ok: false, error: 'Pega el texto primero.' }),
  });
  if (!texto) return;
  if (borrador && !(await confirmar('Ya hay una captura sin confirmar', ['¿Descartarla?'], { aceptar: 'Descartar y seguir' }))) return;
  descartar();
  borrador = formDeLectura(interpretarTexto(texto), { origen: 'texto', textoLeido: texto });
  if (borrador.nota) borrador.nota = 'No reconocí los datos del texto. Complétalos a mano.';
  guardarSesion();
  irA('#/pedido/revisar');
}

ruta('/pedido/nuevo', 'pedidos', async () => {
  recuperarSesion();
  const html = `
    ${borrador ? `<a class="alerta a-aviso" href="#/pedido/revisar">${ico('reloj')}<div><strong>Continuar captura sin confirmar</strong><span>${esc([borrador.modelo, borrador.patron].filter(Boolean).join(' · ') || 'Sin datos aún')}</span></div></a>` : ''}
    <div class="casillas dos grandes" style="margin-top:12px">
      <button type="button" class="casilla accion principal" id="n-foto">${ico('camara')}<span>Tomar foto</span></button>
      <button type="button" class="casilla accion" id="n-galeria">${ico('galeria')}<span>Galería</span></button>
      <button type="button" class="casilla accion" id="n-manual">${ico('editar')}<span>A mano</span></button>
      <button type="button" class="casilla accion" id="n-texto">${ico('texto')}<span>Pegar texto</span></button>
    </div>
    <div class="nota-corta">${ico('escudo')}<span>La foto se lee en tu teléfono. La primera vez descarga el lector (necesita internet). Revisa siempre lo leído.</span></div>`;
  return {
    titulo: 'Nuevo pedido', atras: '#/pedidos', html,
    despues: (raiz) => {
      $('#n-foto', raiz).addEventListener('click', () => iniciarConFoto(true));
      $('#n-galeria', raiz).addEventListener('click', () => iniciarConFoto(false));
      $('#n-texto', raiz).addEventListener('click', iniciarConTexto);
      $('#n-manual', raiz).addEventListener('click', async () => {
        if (borrador && !(await confirmar('Ya hay una captura sin confirmar', ['¿Descartarla y empezar en blanco?'], { aceptar: 'Empezar en blanco' }))) return;
        descartar(); borrador = formVacio(); guardarSesion(); irA('#/pedido/revisar');
      });
    },
  };
});

ruta('/pedido/revisar', 'pedidos', async () => {
  recuperarSesion();
  if (!borrador) { location.replace('#/pedido/nuevo'); return null; }
  if (lectura) return pantallaLeyendo();
  return pantallaForm(borrador, false);
});

ruta('/pedido/:id/editar', 'pedidos', async ({ id }) => {
  const p = pedidoPorId(id);
  return p ? pantallaForm(formDePedido(p), true, p) : sinPedido();
});

function pantallaLeyendo() {
  const url = URL.createObjectURL(foto.mini);
  return {
    titulo: 'Leyendo la hoja', atras: '#/pedido/nuevo',
    html: `<div class="panel leyendo"><img src="${url}" alt="Foto de la hoja"><b id="ocr-texto">${esc(lectura.texto)}</b><div class="progreso"><span id="ocr-barra" style="width:${Math.round(lectura.avance * 100)}%"></span></div><p class="chico-txt">Puede tardar un minuto.</p></div>
      <button type="button" class="btn sec ancho seccion" id="b-saltar">Capturar a mano sin esperar</button>`,
    despues: (raiz) => $('#b-saltar', raiz).addEventListener('click', () => { lectura = null; borrador.nota = 'Captura a mano mirando la foto.'; guardarSesion(); pintar(); }),
  };
}

// ---------- Formulario ----------

const marca = (estado, leido = '') => (estado === 'revisar' ? '<em class="marca revisar">Revisar</em>' : estado === 'pendiente' ? `<em class="marca pendiente">Por confirmar${leido ? ` · leí «${esc(leido)}»` : ''}</em>` : '');

function campoM(f, c, extra = {}) {
  const e = f.estados[c];
  const mostrar = e === 'revisar' || (e === 'pendiente' && !f[c]);
  return `<div class="con-marca ${mostrar ? `m-${e}` : ''}" data-marca="${c}">${campo({ id: c, etiqueta: NOMBRES[c] || c, valor: f[c], extra: `data-c="${c}"`, ...extra })}${mostrar ? marca(e, f.leidos[c]) : ''}</div>`;
}

function htmlTallas(f) {
  return `<div class="chips" id="chips-tallas">${f.tallas.map((t) => `<span class="chip talla-chip">${esc(t)}<button type="button" data-quitar-talla="${esc(t)}" aria-label="Quitar talla ${esc(t)}">×</button></span>`).join('') || '<small class="chico-txt">Elige una serie o escribe tus tallas.</small>'}</div>
    <div class="con-boton">${campo({ id: 'nueva-talla', etiqueta: 'Agregar talla(s)', extra: 'placeholder="46  o  XXL" enterkeyhint="done" autocapitalize="characters"' })}<button type="button" class="btn sec" id="b-talla">${ico('mas2')}</button></div>
    <div class="chips series">${SERIES.map(([n], i) => `<button type="button" class="chip" data-serie="${i}">${n}</button>`).join('')}</div>`;
}

function htmlRenglon(f, r, i) {
  const est = (c) => { const e = r.estados[c]; return e === 'revisar' || (e === 'pendiente' && !r[c]) ? e : ''; };
  const cr = (c, etiqueta, lista) => `<div class="con-marca ${est(c) ? `m-${est(c)}` : ''}">${campo({ id: `r${i}-${c}`, etiqueta, valor: r[c], lista, extra: `data-r="${i}" data-k="${c}"` })}${est(c) ? marca(est(c)) : ''}</div>`;
  return `<div class="renglon" data-renglon="${i}">
    <div class="renglon-cab"><b>Renglón ${i + 1}</b><span class="renglon-total"><b data-total="${i}">${totalFila(f, r)}</b> pzs</span></div>
    <div class="dos-col">${cr('tela', 'Tela', 'dl-telas')}${cr('color', 'Color', 'dl-colores')}</div>
    <div class="dos-col">${cr('tono', 'Tono', 'dl-tonos')}${cr('cliente', 'Cliente', 'dl-clientes')}</div>
    ${f.tallas.length ? `<div class="tallas-grid">${f.tallas.map((t, j) => { const e = r.celdas[k(t)]; const m = e === 'revisar' || (e === 'pendiente' && String(r.cant[k(t)] ?? '') === '') ? e : ''; return `<label class="talla-celda ${m ? `m-${m}` : ''}" for="r${i}-t${j}"><span>${esc(t)}</span><input id="r${i}-t${j}" type="number" min="0" step="1" inputmode="numeric" data-r="${i}" data-t="${esc(k(t))}" value="${esc(r.cant[k(t)] ?? '')}" placeholder="${m === 'pendiente' ? '?' : '0'}"></label>`; }).join('')}</div>` : '<p class="chico-txt">Agrega tallas arriba.</p>'}
    ${r.avisos?.length ? `<div class="material-aviso">${r.avisos.map(esc).join('<br>')}</div>` : ''}
    <div class="fila"><button type="button" class="btn sec chico" data-duplicar="${i}">${ico('copiar')}Duplicar</button>${f.renglones.length > 1 ? `<button type="button" class="btn peligro-suave chico" data-quitar-renglon="${i}">Quitar</button>` : ''}</div></div>`;
}

const htmlMaterial = (m, i) => `<div class="material-fila" data-material="${i}">
  <div class="con-boton">${selector({ id: `m${i}-tipo`, etiqueta: 'Tipo', opciones: [['forro', 'Forro'], ['auxiliar', 'Material auxiliar'], ['principal', 'Tela principal']], valor: m.tipo, extra: `data-m="${i}" data-k="tipo"` })}<button type="button" class="btn sec" data-quitar-material="${i}" aria-label="Quitar material">×</button></div>
  ${campo({ id: `m${i}-tela`, etiqueta: 'Nombre', valor: m.tela, lista: m.tipo === 'forro' ? 'dl-forros' : 'dl-telas', extra: `data-m="${i}" data-k="tela" ${m.tipo === 'forro' ? 'placeholder="Magali"' : ''}` })}
  <div class="dos-col">${campo({ id: `m${i}-color`, etiqueta: 'Color', valor: m.color, lista: 'dl-colores', extra: `data-m="${i}" data-k="color"` })}${campo({ id: `m${i}-tono`, etiqueta: 'Tono', valor: m.tono, lista: 'dl-tonos', extra: `data-m="${i}" data-k="tono"` })}</div></div>`;

function htmlMuestras(f) {
  const coincidencias = L.coincidenciasMuestra(E.muestras, f.patron, f.modelo);
  const vistas = new Set(coincidencias.map((c) => c.muestra.id));
  const otras = f.muestraIds.filter((id) => !vistas.has(id)).map(muestraPorId).filter(Boolean).map((muestra) => ({ muestra, por: [] }));
  const todas = [...coincidencias, ...otras];
  if (!todas.length) return '';
  return `<div class="grupo-form"><h2>${coincidencias.length ? (coincidencias.length === 1 ? 'Hay una muestra que coincide' : `${coincidencias.length} muestras coinciden`) : 'Muestras relacionadas'}</h2>
    ${todas.map((c) => `<label class="elegir-muestra"><input type="checkbox" data-muestra="${c.muestra.id}" ${f.muestraIds.includes(c.muestra.id) ? 'checked' : ''}><div>${miniMuestra(c.muestra, '', c.por.length ? `Mismo ${c.por.join(' y ')}` : '')}<span class="chico-txt">Relacionar con este pedido</span></div></label>`).join('')}</div>`;
}

const textoTotal = (f) => {
  const t = totalForm(f);
  return `<span>Total general</span><b>${t}</b><span>piezas</span>${f.totalHoja !== null && f.totalHoja !== undefined && f.totalHoja !== t ? `<em class="marca revisar">La hoja dice ${f.totalHoja}</em>` : ''}`;
};

function pantallaForm(f, edicion, p = null) {
  const nPend = pendientesDe({ ...f, porConfirmar: [] }).length, nRev = marcadosRevisar(f);
  const telas = [...valoresUnicos('nombre'), ...E.pedidos.flatMap((x) => (x.renglones || []).map((r) => r.tela))];
  const html = `
    ${f.nota ? `<div class="alerta a-aviso">${ico('alerta')}<div><span>${esc(f.nota)}</span></div></div>` : ''}
    ${!edicion && !f.nota && f.origen !== 'manual' ? `<div class="alerta a-info">${ico('ayuda')}<div><strong>Revisa contra la hoja</strong><span>${nPend} por confirmar · ${nRev} para revisar. La lectura puede equivocarse aun sin marcas.</span></div></div>` : ''}
    ${edicion && f.porConfirmar.length ? `<div class="grupo-form" id="por-confirmar"><h2>Quedó por confirmar</h2>${f.porConfirmar.map((x, i) => `<label class="interruptor"><input type="checkbox" data-confirmado="${i}"><span>${esc(x)}: ya está</span></label>`).join('')}</div>` : ''}
    <div class="foto-hoja-form" id="foto-form" hidden><div class="ff-marco"><img id="ff-img" alt="Foto original de la hoja"></div>
      <div class="fila"><button type="button" class="btn sec chico" id="ff-fijar">${ico('pin')}Fijar</button><button type="button" class="btn sec chico" id="ff-zoom">${ico('buscar')}Acercar</button><button type="button" class="btn sec chico" id="ff-cambiar">${ico('camara')}Cambiar</button></div></div>
    <button type="button" class="btn sec ancho" id="ff-poner" hidden>${ico('camara')}Agregar foto de la hoja</button>
    <form class="formulario" id="form-pedido" novalidate>
      <div class="grupo-form"><h2>Encabezado</h2>
        <div class="corte-auto"><span>No. corte</span><b>${edicion ? esc(f.folio) : 'Automático'}</b><small>${edicion ? 'No cambia' : 'Se crea al confirmar'}</small></div>
        <div class="dos-col">${campoM(f, 'patron')}${campoM(f, 'modelo')}</div>
        ${campoM(f, 'maquilero', { lista: 'dl-maqui' })}
        ${campoM(f, 'descripcion')}
        <div class="dos-col">${campoM(f, 'fechaEntrega', { tipo: 'date' })}${campo({ id: 'fechaRecepcion', etiqueta: 'Recibido', tipo: 'date', valor: f.fechaRecepcion, extra: 'data-c="fechaRecepcion"' })}</div>
      </div>
      <div class="grupo-form"><h2>Tallas</h2><div id="zona-tallas" class="pila-chica">${htmlTallas(f)}</div></div>
      <div class="grupo-form"><h2>Telas y colores</h2><div id="zona-renglones" class="pila">${f.renglones.map((r, i) => htmlRenglon(f, r, i)).join('')}</div>
        <button type="button" class="btn sec ancho" id="b-renglon">${ico('mas2')}Agregar renglón</button>
        <div class="gran-total-form" id="total-form" aria-live="polite">${textoTotal(f)}</div></div>
      <div class="grupo-form"><h2>Forro y otros materiales</h2><div id="zona-materiales" class="pila">${f.materiales.map(htmlMaterial).join('')}</div>
        <div class="fila"><button type="button" class="btn sec chico" data-nuevo-material="forro">${ico('mas2')}Forro</button><button type="button" class="btn sec chico" data-nuevo-material="auxiliar">${ico('mas2')}Auxiliar</button></div></div>
      <div id="zona-muestras">${htmlMuestras(f)}</div>
      <details class="grupo-form plegable" ${edicion || f.observaciones ? 'open' : ''}><summary>Más datos</summary>
        <div class="dos-col">${selector({ id: 'prioridad', etiqueta: 'Prioridad', opciones: L.PRIORIDADES, valor: f.prioridad, extra: 'data-c="prioridad"' })}${edicion ? '' : selector({ id: 'estado', etiqueta: 'Estado inicial', opciones: L.ESTADOS_PEDIDO.filter(([e]) => !L.ESTADOS_EN_CORTE.includes(e) && e !== 'finalizado' && e !== 'material_reservado' && e !== 'trazo_realizado'), valor: f.estado, extra: 'data-c="estado"' })}</div>
        <div class="dos-col">${selector({ id: 'aprobMuestra', etiqueta: 'Muestra', opciones: L.APROBACIONES, valor: f.aprobMuestra, extra: 'data-c="aprobMuestra"' })}${selector({ id: 'aprobGraduacion', etiqueta: 'Graduación', opciones: L.APROBACIONES, valor: f.aprobGraduacion, extra: 'data-c="aprobGraduacion"' })}</div>
        ${areaTexto({ id: 'observaciones', etiqueta: 'Observaciones', valor: f.observaciones, filas: 2 })}
      </details>
      <button type="submit" class="btn ancho confirmar" id="guardar">${ico('check')}${edicion ? 'Guardar cambios' : 'Confirmar pedido'}</button>
      ${edicion ? '' : '<button type="button" class="btn peligro-suave ancho" id="b-descartar">Descartar captura</button>'}
    </form>
    ${datalist('dl-telas', telas)}${datalist('dl-forros', ['Magali', ...valoresUnicos('nombre', E.rollos.filter((r) => r.tipoMaterial === 'forro'))])}
    ${datalist('dl-colores', [...valoresUnicos('color'), ...E.pedidos.flatMap((x) => (x.renglones || []).map((r) => r.color))])}${datalist('dl-tonos', valoresUnicos('tono'))}
    ${datalist('dl-clientes', E.pedidos.flatMap((x) => (x.renglones || []).map((r) => r.cliente)))}${datalist('dl-maqui', E.pedidos.map((x) => x.maquilero))}`;

  return {
    titulo: edicion ? `Editar ${p.folio}` : 'Revisar pedido', atras: edicion ? `#/pedido/${p.id}` : '#/pedido/nuevo', html,
    despues: (raiz) => montarForm(raiz, f, edicion, p),
  };
}

function montarForm(raiz, f, edicion, p) {
  montarDictado(raiz);
  const persistir = () => { if (!edicion) guardarSesion(); };
  let fotoNueva = null;           // en edición
  const form = $('#form-pedido', raiz);

  // ----- foto de la hoja -----
  const pintarFoto = async () => {
    const actual = edicion ? fotoNueva : foto;
    const url = actual ? URL.createObjectURL(actual.blob) : edicion && p.fotoHojaId ? await D.urlFoto(p.fotoHojaId) : null;
    $('#foto-form', raiz).hidden = !url;
    $('#ff-poner', raiz).hidden = !!url;
    if (url) $('#ff-img', raiz).src = url;
  };
  const cambiarFoto = async () => {
    const eleccion = await dialogo({ titulo: 'Foto de la hoja', html: '<label class="interruptor"><input type="radio" name="origen" value="camara" checked><span>Cámara</span></label><label class="interruptor"><input type="radio" name="origen" value="galeria"><span>Galería</span></label>', aceptar: 'Seguir', leer: (el) => ({ ok: true, valor: $('input[name=origen]:checked', el).value }) });
    if (!eleccion) return;
    const [archivo] = await pedirArchivo({ camara: eleccion === 'camara' });
    if (!archivo) return;
    try {
      const nueva = await copiaDe(archivo);
      if (edicion) fotoNueva = nueva; else { foto = nueva; borrador.tuvoFoto = true; persistir(); }
      await pintarFoto();
      if (!edicion && (await confirmar('¿Leer la foto?', ['Lo leído reemplazará lo que ya está en el formulario.'], { aceptar: 'Leer foto' }))) leer();
    } catch (e) { console.error(e); toast('No se pudo abrir la foto.', 'error'); }
  };
  $('#ff-poner', raiz).addEventListener('click', cambiarFoto);
  $('#ff-cambiar', raiz).addEventListener('click', cambiarFoto);
  $('#ff-fijar', raiz).addEventListener('click', (e) => { const on = $('#foto-form', raiz).classList.toggle('fija'); e.currentTarget.classList.toggle('activo', on); });
  $('#ff-zoom', raiz).addEventListener('click', (e) => { const on = $('#foto-form', raiz).classList.toggle('zoom'); e.currentTarget.classList.toggle('activo', on); });
  pintarFoto();

  // ----- repintados parciales -----
  const total = () => { $('#total-form', raiz).innerHTML = textoTotal(f); f.renglones.forEach((r, i) => { const el = $(`[data-total="${i}"]`, raiz); if (el) el.textContent = totalFila(f, r); }); };
  const renglones = () => { $('#zona-renglones', raiz).innerHTML = f.renglones.map((r, i) => htmlRenglon(f, r, i)).join(''); total(); };
  const tallas = () => { $('#zona-tallas', raiz).innerHTML = htmlTallas(f); renglones(); };
  const materiales = () => { $('#zona-materiales', raiz).innerHTML = f.materiales.map(htmlMaterial).join(''); };
  const muestras = () => { $('#zona-muestras', raiz).innerHTML = htmlMuestras(f); };
  const agregarTallas = (lista) => {
    const ya = new Set(f.tallas.map(k));
    for (const t of lista) if (t && !ya.has(k(t))) { f.tallas.push(t); ya.add(k(t)); }
    f.tallas = L.ordenarTallas(f.tallas);
    tallas(); persistir();
  };
  const agregarEscritas = () => {
    const lista = val(raiz, 'nueva-talla').split(/[\s,;]+/).filter(Boolean).map((t) => t.toUpperCase());
    if (!lista.length) { toast('Escribe la talla.', 'aviso'); return; }
    agregarTallas(lista);
    $('#nueva-talla', raiz).focus();
  };

  // ----- escribir -----
  const alEscribir = (el) => {
    const d = el.dataset;
    if (d.c) {
      f[d.c] = el.value;
      if (f.estados[d.c]) { delete f.estados[d.c]; const w = el.closest('.con-marca'); if (w) { w.className = 'con-marca'; $('.marca', w)?.remove(); } }
      if (d.c === 'patron' || d.c === 'modelo') muestras();
    } else if (d.r !== undefined) {
      const r = f.renglones[Number(d.r)];
      if (d.t !== undefined) {
        r.cant[d.t] = el.value === '' ? '' : Math.max(0, Math.round(Number(el.value) || 0));
        if (r.celdas[d.t]) { delete r.celdas[d.t]; el.closest('.talla-celda').className = 'talla-celda'; }
        r.avisos = [];
        $('.material-aviso', el.closest('.renglon'))?.remove();
        total();
      } else {
        r[d.k] = el.value;
        if (r.estados[d.k]) { delete r.estados[d.k]; const w = el.closest('.con-marca'); if (w) { w.className = 'con-marca'; $('.marca', w)?.remove(); } }
      }
    } else if (d.m !== undefined) {
      f.materiales[Number(d.m)][d.k] = el.value;
    } else if (el.id === 'observaciones') f.observaciones = el.value;
    else return;
    persistir();
  };
  form.addEventListener('input', (e) => alEscribir(e.target));
  form.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.muestra) {
      const id = Number(el.dataset.muestra);
      f.muestraIds = el.checked ? [...new Set([...f.muestraIds, id])] : f.muestraIds.filter((x) => x !== id);
      persistir();
      return;
    }
    if (el.tagName === 'SELECT') { alEscribir(el); if (el.dataset.m !== undefined && el.dataset.k === 'tipo') materiales(); }
    if (el.id === 'observaciones') alEscribir(el);
  });
  // el dictado escribe sin disparar eventos
  $('[data-dictar="observaciones"]', raiz)?.addEventListener('blur', () => { f.observaciones = $('#observaciones', raiz).value; persistir(); });
  form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); if (e.target.id === 'nueva-talla') agregarEscritas(); else e.target.blur(); } });

  form.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (b.id === 'b-talla') agregarEscritas();
    else if (d.serie) agregarTallas(SERIES[Number(d.serie)][1]);
    else if (d.quitarTalla !== undefined) {
      const t = d.quitarTalla;
      if (f.renglones.some((r) => Number(r.cant[k(t)]) > 0) && !(await confirmar(`Quitar talla ${t}`, ['Tiene cantidades anotadas; se quitarán.'], { aceptar: 'Quitar', peligro: true }))) return;
      f.tallas = f.tallas.filter((x) => x !== t);
      for (const r of f.renglones) { delete r.cant[k(t)]; delete r.celdas[k(t)]; }
      tallas(); persistir();
    } else if (b.id === 'b-renglon') {
      f.renglones.push(renglonVacio(f.renglones[f.renglones.length - 1])); renglones(); persistir();
      $(`#r${f.renglones.length - 1}-tela`, raiz)?.focus();
    } else if (d.duplicar !== undefined) {
      const i = Number(d.duplicar);
      f.renglones.splice(i + 1, 0, { ...structuredClone(f.renglones[i]), estados: {}, celdas: {}, avisos: [] }); renglones(); persistir();
    } else if (d.quitarRenglon !== undefined) {
      const i = Number(d.quitarRenglon);
      if (filaUsada(f, f.renglones[i]) && !(await confirmar(`Quitar renglón ${i + 1}`, [`${[f.renglones[i].tela, f.renglones[i].color].filter(Boolean).join(' ') || 'Sin nombre'} · ${totalFila(f, f.renglones[i])} piezas.`], { aceptar: 'Quitar', peligro: true }))) return;
      f.renglones.splice(i, 1); renglones(); persistir();
    } else if (d.nuevoMaterial) {
      f.materiales.push({ tipo: d.nuevoMaterial, tela: '', color: '', tono: '' }); materiales(); persistir();
      $(`#m${f.materiales.length - 1}-tela`, raiz)?.focus();
    } else if (d.quitarMaterial !== undefined) {
      f.materiales.splice(Number(d.quitarMaterial), 1); materiales(); persistir();
    }
  });
  $('#b-descartar', raiz)?.addEventListener('click', async () => {
    if (!(await confirmar('Descartar captura', ['Se pierde lo capturado. No se ha creado ningún folio.'], { aceptar: 'Descartar', peligro: true }))) return;
    descartar(); irA('#/pedidos');
  });

  // ----- confirmar -----
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    await ocupado($('#guardar', raiz), async () => {
      f.observaciones = $('#observaciones', raiz).value;
      if (!f.modelo.trim() && !f.patron.trim()) { await aviso('Falta el modelo', 'Escribe al menos el modelo o el patrón.'); return; }
      const resueltos = new Set($$('[data-confirmado]', raiz).filter((c) => c.checked).map((c) => f.porConfirmar[Number(c.dataset.confirmado)]));
      const porConfirmar = pendientesDe({ ...f, porConfirmar: f.porConfirmar.filter((x) => !resueltos.has(x)) });
      const renglonesFinales = L.limpiarRenglones(aRenglones(f));
      const datos = {
        id: f.id, patron: f.patron, modelo: f.modelo, maquilero: f.maquilero, descripcion: f.descripcion, fechaRecepcion: f.fechaRecepcion, fechaEntrega: f.fechaEntrega,
        prioridad: f.prioridad, aprobMuestra: f.aprobMuestra, aprobGraduacion: f.aprobGraduacion, observaciones: f.observaciones,
        renglones: renglonesFinales, materiales: f.materiales, muestraIds: f.muestraIds, porConfirmar, textoLeido: f.textoLeido, esDemo: f.esDemo,
      };
      const sinNombre = renglonesFinales.filter((r) => !r.tela && r.tallas.length).length;
      const vacios = renglonesFinales.filter((r) => !r.tallas.length).length;
      const alertas = [
        !renglonesFinales.length ? 'No hay renglones de tela.' : '',
        sinNombre ? `${sinNombre} renglón(es) sin nombre de tela.` : '',
        vacios ? `${vacios} renglón(es) sin cantidades.` : '',
        !f.fechaEntrega ? 'Sin fecha de entrega.' : '',
        f.totalHoja !== null && f.totalHoja !== undefined && f.totalHoja !== totalForm(f) ? `La hoja dice ${f.totalHoja} piezas y aquí suman ${totalForm(f)}.` : '',
        porConfirmar.length ? `Queda por confirmar: ${porConfirmar.join('; ')}.` : '',
      ].filter(Boolean);
      if (edicion) {
        if (alertas.length && !(await confirmar('Guardar cambios', alertas, { aceptar: 'Guardar así' }))) return;
        const r = await D.guardarPedido(datos, { fotoHoja: fotoNueva });
        if (!r.ok) { await aviso('No se pudo guardar', r.error); return; }
        await recargar(); toast('Cambios guardados'); irA(`#/pedido/${r.id}`);
        return;
      }
      const estadoInicial = porConfirmar.length && f.estado === 'recibido' ? 'pendiente_revision' : f.estado;
      const coincidencias = L.coincidenciasMuestra(E.muestras, f.patron, f.modelo);
      const ligar = await dialogo({
        titulo: 'Confirmar pedido',
        html: `<div class="resumen-confirmar"><b>${esc([f.modelo, f.patron].filter(Boolean).join(' · '))}</b><span>${renglonesFinales.length} renglón(es) · <b>${totalForm(f)}</b> piezas</span><span>Entrega ${f.fechaEntrega ? fecha(f.fechaEntrega) : 'sin fecha'}</span></div>
          ${alertas.length ? `<ul class="lista-aviso">${alertas.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
          ${estadoInicial !== f.estado ? '<p class="chico-txt">Quedará en «Pendiente de revisión».</p>' : ''}
          ${coincidencias.length ? `<p><b>¿Relacionar con muestra?</b></p>${coincidencias.map((c) => `<label class="elegir-muestra"><input type="checkbox" data-ligar="${c.muestra.id}" ${f.muestraIds.includes(c.muestra.id) ? 'checked' : ''}><div>${miniMuestra(c.muestra, '', `Mismo ${c.por.join(' y ')}`)}</div></label>`).join('')}` : ''}
          <p class="chico-txt">Al confirmar se genera el folio y su QR.</p>`,
        aceptar: 'Confirmar pedido', cancelar: 'Seguir revisando',
        leer: (el) => {
          const marcadas = $$('[data-ligar]', el).filter((c) => c.checked).map((c) => Number(c.dataset.ligar));
          const mostradas = new Set(coincidencias.map((c) => c.muestra.id));
          return { ok: true, valor: { ids: [...f.muestraIds.filter((i) => !mostradas.has(i)), ...marcadas] } };
        },
      });
      if (!ligar) return;
      const r = await D.guardarPedido({ ...datos, muestraIds: ligar.ids, estado: estadoInicial }, { fotoHoja: foto });
      if (!r.ok) { await aviso('No se pudo guardar', r.error); return; }
      descartar();
      await recargar();
      D.pedirPersistencia();
      irA(`#/pedido/${r.id}/listo`);
    });
  });
}

ruta('/pedido/:id/listo', 'pedidos', async ({ id }) => {
  const p = pedidoPorId(id);
  if (!p) return sinPedido();
  const url = urlPedido(p.uid, E.config);
  return {
    titulo: 'Pedido confirmado', atras: '#/pedidos',
    html: `<div class="panel confirmado">${ico('check', 'sello')}<span class="chico-txt">No. de corte</span><span class="folio enorme">${esc(p.folio)}</span><div class="sub">${esc([p.modelo, p.patron].filter(Boolean).join(' · '))} · ${L.totalPedido(p)} piezas</div>
      <div class="qr-grande" data-url="${esc(url)}">${qrSvg(url)}</div>${p.esDemo ? badge('Dato de prueba', 'info') : ''}</div>
      <div class="casillas dos acciones-exp">
        <a class="casilla accion principal" href="#/pedido/${p.id}">${ico('pedidos')}<span>Abrir expediente</span></a>
        <button type="button" class="casilla accion" id="b-qr">${ico('imprimir')}<span>Etiqueta / QR</span></button>
        <button type="button" class="casilla accion" id="b-copiar">${ico('copiar')}<span>Copiar folio</span></button>
        <a class="casilla accion" href="#/pedido/nuevo">${ico('mas2')}<span>Otro pedido</span></a>
      </div>`,
    despues: (raiz) => {
      $('#b-qr', raiz).addEventListener('click', () => abrirQR(p));
      $('#b-copiar', raiz).addEventListener('click', () => copiarTexto(p.folio));
    },
  };
});
