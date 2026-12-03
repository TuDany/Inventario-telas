// inventario.js — Inicio, lista de rollos, registro y edición, ficha, escáner y etiquetas.

import * as L from './logica.js';
import * as D from './db.js';
import { E, rolloPorCodigo, totales, ubicacionesActivas, valoresUnicos, reservasDeRollo, numeroPedido, recargar } from './estado.js';
import {
  $, $$, esc, ico, fecha, fechaHora, m, mSigno, badge, medidor, toast, dialogo, confirmar, aviso, correr, ocupado,
  campo, selector, areaTexto, datalist, val, campoFoto, montarFotos, montarDictado, cargarFotos, badgeEstado, textoDias, badgePrioridad,
} from './ui.js';
import { ruta, irA, refrescar, alSalir } from './nucleo.js';
import { qrSvg } from './qr.js';
import { urlRollo, imprimirEtiquetas, etiquetaPNG, etiquetaHtml, FORMATOS } from './etiquetas.js';
import { soportaEscaner, iniciarEscaner, extraerCodigo } from './escaner.js';
import { descargar } from './exportar.js';
import { liberarReserva, registrarConsumoReal } from './operaciones.js';

const href = (codigo) => `#/rollo/${encodeURIComponent(codigo)}`;

// =====================================================================
// Piezas reutilizables
// =====================================================================

export function tarjetaRollo(r) {
  const t = totales(r.codigo);
  const detalle = [r.color, r.tono].filter(Boolean).join(', ');
  const baja = r.estado === 'baja';
  return `<a class="item" href="${href(r.codigo)}" ${baja ? 'style="opacity:.6"' : ''}>
    <div class="foto-prev" ${r.fotoTelaId ? `data-foto="${r.fotoTelaId}"` : ''}>${r.fotoTelaId ? '' : ico('rollo')}</div>
    <div class="item-cuerpo">
      <div class="item-titulo"><b>${esc(r.nombre)}</b><span class="cod">${esc(r.codigo)}</span></div>
      <div class="item-linea"><span>${esc(detalle || 'Sin color registrado')}</span>${r.anchoCm ? `<span>${r.anchoCm} cm de ancho</span>` : ''}${baja ? badge('Baja', 'neutro') : ''}${r.esDemo ? badge('Prueba', 'info') : ''}</div>
      <div class="item-linea">${ico('pin')}<span>${esc(r.ubicacion || 'Sin ubicación')}</span></div>
      ${baja ? '' : medidor(r, t)}
      ${baja ? '' : `<div class="mini-cifras"><span>Disponible <b>${L.formatoM(t.disponible)}</b> m</span><span>Reservado <b>${L.formatoM(t.reservado)}</b></span><span>Físico <b>${L.formatoM(t.fisico)}</b></span></div>`}
    </div></a>`;
}

function cantidadMov(mv) {
  if (mv.deltaFisico) return `<span class="${mv.deltaFisico > 0 ? 'pos' : 'neg'}">${mSigno(mv.deltaFisico)}</span>${mv.deltaReservado ? `<small>reservado ${mSigno(mv.deltaReservado)}</small>` : ''}`;
  if (mv.deltaReservado) return `<span>${mSigno(mv.deltaReservado)}</span><small>reservado</small>`;
  if (mv.tipo === 'entrega_corte') return `<span>${m(mv.metros)}</span><small>a corte</small>`;
  return '';
}

export function filaMovimiento(mv, { mostrarRollo = false } = {}) {
  const ped = mv.pedidoId ? numeroPedido(mv.pedidoId) : '';
  const partes = [];
  if (mostrarRollo) partes.push(`<a href="${href(mv.rolloId)}">${esc(mv.rolloId)}</a>`);
  if (mv.tipo === 'ubicacion') partes.push(`${esc(mv.ubicacionAnterior || 'sin ubicación')} a ${esc(mv.ubicacionNueva || '')}`);
  else if (mv.motivo) partes.push(esc(mv.motivo));
  if (ped) partes.push(`pedido ${esc(ped)}`);
  if (mv.observaciones) partes.push(esc(mv.observaciones));
  return `<div class="mov mov-${esc(mv.tipo)}"><span class="mov-punto"></span><div><div class="mov-tipo">${esc(L.TIPOS_MOV[mv.tipo] || mv.tipo)}${mv.esDemo ? ' ' + badge('Prueba', 'info') : ''}</div><div class="mov-det">${partes.join(' — ')}</div><div class="mov-det">${fechaHora(mv.fecha)}</div></div><div class="mov-cant">${cantidadMov(mv)}</div></div>`;
}

const ordenarMovs = (lista) => [...lista].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || b.id - a.id);

function pedirDatos({ titulo, html, aceptar, leer, peligro = false, montar }) {
  return dialogo({ titulo, html, aceptar, leer, peligro, montar: (el) => { montarDictado(el); montar?.(el); } });
}

function chipsUbicacion(idInput) {
  const usadas = ubicacionesActivas().slice(0, 8);
  if (!usadas.length) return '';
  return `<div class="chips" data-chips-ubic="${idInput}">${usadas.map((u) => `<button type="button" class="chip" data-valor="${esc(u)}">${esc(u)}</button>`).join('')}</div>`;
}
function montarChipsUbicacion(raiz) {
  for (const c of $$('[data-chips-ubic]', raiz)) {
    c.addEventListener('click', (e) => {
      const b = e.target.closest('[data-valor]');
      if (!b) return;
      const inp = $(`#${c.dataset.chipsUbic}`, raiz);
      inp.value = b.dataset.valor;
      for (const x of $$('.chip', c)) x.classList.toggle('activo', x === b);
    });
  }
}

// =====================================================================
// Inicio
// =====================================================================

function alerta(tono, icono, titulo, detalle, destino) {
  const tag = destino ? 'a' : 'div';
  return `<${tag} class="alerta a-${tono}" ${destino ? `href="${destino}"` : ''}>${ico(icono)}<div><strong>${esc(titulo)}</strong>${detalle ? `<span>${esc(detalle)}</span>` : ''}</div></${tag}>`;
}

function diasDesde(iso) {
  if (!iso) return null;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}

ruta('/', 'inicio', async () => {
  const hay = E.rollos.length > 0;
  const r = L.resumenInicio({ rollos: E.rollos, mapaTot: E.mapaTot, pedidos: E.pedidos, umbralPocoM: E.config.umbralPocoM, diasAlerta: E.config.diasAlerta });
  const errores = L.verificarIntegridad({ rollos: E.rollos, movimientos: E.movimientos, reservas: E.reservas }).filter((p) => p.nivel === 'error');

  const alertas = [];
  if (errores.length) alertas.push(alerta('peligro', 'alerta', 'El inventario tiene una inconsistencia', `${errores.length} problema(s) detectado(s). Revisa antes de seguir registrando.`, '#/reportes'));
  const dr = diasDesde(E.ultimoRespaldo);
  if ((hay || E.pedidos.length) && (dr === null || dr >= 7)) {
    alertas.push(alerta('aviso', 'bajar', dr === null ? 'Todavía no has hecho un respaldo' : `Tu último respaldo fue hace ${dr} días`, 'Haz uno y guárdalo fuera del teléfono (Drive, WhatsApp o correo).', '#/config'));
  }
  for (const p of r.detenidos) alertas.push(alerta('peligro', 'alerta', `Pedido ${p.numero} detenido por falta de material`, p.modelo, `#/pedido/${p.id}`));
  for (const p of L.ordenarPedidos(r.vencidos)) alertas.push(alerta('peligro', 'alerta', `Pedido ${p.numero} vencido`, `${p.modelo}. ${textoDias(p.fechaEntrega).texto}.`, `#/pedido/${p.id}`));
  for (const p of L.ordenarPedidos(r.proximos)) alertas.push(alerta('aviso', 'pedidos', `Pedido ${p.numero}: ${textoDias(p.fechaEntrega).texto.toLowerCase()}`, p.modelo, `#/pedido/${p.id}`));

  const pendOrden = L.ordenarPedidos(r.pendientes).slice(0, 3);
  const entradas = ordenarMovs(E.movimientos.filter((x) => x.tipo === 'entrada')).slice(0, 3);
  const ultimos = ordenarMovs(E.movimientos).slice(0, 6);

  const bienvenida = !hay ? `<div class="panel vacio"><h2>Aún no hay rollos</h2><p>Registra el primero cuando llegue tela, o carga datos de prueba (ficticios) para conocer la aplicación.</p><a class="btn" href="#/registrar">Registrar el primer rollo</a><a class="btn sec" href="#/config">Cargar datos de prueba</a></div>` : '';

  const html = `
    <div class="atajos">
      <a class="atajo primario" href="#/registrar">${ico('mas2')}Registrar rollo</a>
      <a class="atajo claro" href="#/escanear">${ico('qr')}Escanear QR</a>
    </div>
    ${bienvenida}
    ${hay ? `<div class="panel seccion" style="margin-top:14px">
      <div class="sub">Metros físicos en el taller</div>
      <div class="gran-cifra"><b>${L.formatoM(r.fisico)}</b><span>m en ${r.totalRollos} ${r.totalRollos === 1 ? 'rollo' : 'rollos'}</span></div>
      <div style="margin-top:12px">${medidorTotal(r)}</div>
      <div class="cifras" style="grid-template-columns:1fr 1fr 1fr">
        <div class="cifra"><b>${L.formatoM(r.disponible)}</b><span><i class="i-disp"></i>Disponible</span></div>
        <div class="cifra"><b>${L.formatoM(r.reservado)}</b><span><i class="i-res"></i>Reservado</span></div>
        <div class="cifra"><b>${r.pendientes.length}</b><span>Pedidos pendientes</span></div>
      </div></div>` : ''}
    ${alertas.length ? `<div class="seccion"><h2>Requiere atención</h2>${alertas.join('')}</div>` : (hay ? `<div class="seccion">${alerta('ok', 'check', 'Todo en orden', 'No hay pedidos vencidos, detenidos ni inconsistencias.')}</div>` : '')}
    ${r.pendientes.length ? `<div class="seccion"><h2>Pedidos pendientes<a href="#/pedidos">Ver los ${r.pendientes.length}</a></h2><div class="lista">${pendOrden.map(pedidoMini).join('')}</div></div>` : ''}
    ${r.pocos.length ? `<div class="seccion"><h2>Poca tela<a href="#/inventario">Inventario</a></h2><div class="lista">${r.pocos.slice(0, 4).map((x) => tarjetaRollo(x.rollo)).join('')}</div><p class="chico-txt" style="margin-top:8px">Se avisa cuando quedan ${L.formatoM(E.config.umbralPocoM)} m disponibles o menos. Se cambia en Configuración.</p></div>` : ''}
    ${entradas.length ? `<div class="seccion"><h2>Últimas entradas</h2><div class="panel historial">${entradas.map((x) => filaMovimiento(x, { mostrarRollo: true })).join('')}</div></div>` : ''}
    ${ultimos.length ? `<div class="seccion"><h2>Últimos movimientos<a href="#/movimientos">Ver todos</a></h2><div class="panel historial">${ultimos.map((x) => filaMovimiento(x, { mostrarRollo: true })).join('')}</div></div>` : ''}`;
  return { titulo: 'Inicio', html, despues: (raiz) => cargarFotos(raiz, D.urlFoto) };
});

function medidorTotal(r) {
  const fis = Math.max(r.fisico, 0.01);
  return `<div class="medidor grande" role="img" aria-label="Disponible ${L.formatoM(r.disponible)} m, reservado ${L.formatoM(r.reservado)} m"><span class="m-disp" style="width:${(Math.max(0, r.disponible) / fis * 100).toFixed(2)}%"></span><span class="m-res" style="width:${(Math.min(r.reservado, r.fisico) / fis * 100).toFixed(2)}%"></span></div>`;
}

export function pedidoMini(p) {
  const d = textoDias(p.fechaEntrega);
  return `<a class="item pedido" href="#/pedido/${p.id}"><div class="item-cuerpo"><div class="item-titulo"><b>${esc(p.numero)}, ${esc(p.modelo)}</b></div><div class="badges">${badgeEstado(p.estado)}${badgePrioridad(p.prioridad)}${badge(d.texto, d.tono)}</div></div></a>`;
}

// =====================================================================
// Inventario (lista, por tela, por ubicación)
// =====================================================================

const filtro = { texto: '', material: 'todos', modo: 'rollos', bajas: false };

function pajar(r) {
  return L.normalizar([r.codigo, r.nombre, r.tipoTela, r.proveedor, r.color, r.tono, r.ubicacion, r.estampado, r.colorFondo, r.recibio, r.observaciones].join(' '));
}

function rollosFiltrados() {
  const tokens = L.normalizar(filtro.texto).split(' ').filter(Boolean);
  return E.rollos
    .filter((r) => (filtro.bajas ? true : r.estado === 'activo'))
    .filter((r) => filtro.material === 'todos' || (r.tipoMaterial || 'principal') === filtro.material)
    .filter((r) => { const h = pajar(r); return tokens.every((t) => h.includes(t)); })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || (a.color || '').localeCompare(b.color || '', 'es') || a.codigo.localeCompare(b.codigo));
}

function resumenGrupo(rs) {
  let f = 0, re = 0;
  for (const r of rs) { const t = totales(r.codigo); f += t.fisicoCm; re += t.reservadoCm; }
  return { fisico: f / 100, reservado: re / 100, disponible: (f - re) / 100 };
}

function grupo(titulo, sub, rs, abierto) {
  const s = resumenGrupo(rs);
  return `<details class="panel" ${abierto ? 'open' : ''} style="padding:0"><summary style="list-style:none;cursor:pointer;padding:14px 16px;display:grid;gap:4px"><div class="item-titulo"><b>${esc(titulo)}</b><span class="cod">${rs.length} ${rs.length === 1 ? 'rollo' : 'rollos'}</span></div>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}<div class="mini-cifras"><span>Disponible <b>${L.formatoM(s.disponible)}</b> m</span><span>Reservado <b>${L.formatoM(s.reservado)}</b></span><span>Físico <b>${L.formatoM(s.fisico)}</b></span></div></summary><div class="lista" style="padding:0 12px 12px">${rs.map(tarjetaRollo).join('')}</div></details>`;
}

function listaInventario() {
  const rs = rollosFiltrados();
  if (!E.rollos.length) return `<div class="panel vacio"><p><strong>Todavía no hay rollos registrados.</strong></p><a class="btn" href="#/registrar">Registrar rollo</a></div>`;
  if (!rs.length) return `<div class="panel vacio"><p><strong>No encontré rollos con esa búsqueda.</strong></p><p>Prueba con el código, el color, el proveedor o la ubicación.</p></div>`;
  const abierto = !!filtro.texto.trim();
  let cuerpo;
  if (filtro.modo === 'telas') {
    const mapa = new Map();
    for (const r of rs) { const k = `${r.tipoMaterial}|${L.normalizar(r.nombre)}`; if (!mapa.has(k)) mapa.set(k, []); mapa.get(k).push(r); }
    cuerpo = [...mapa.values()].map((g) => grupo(g[0].nombre, `${L.TIPOS_MATERIAL[g[0].tipoMaterial] || ''}${[...new Set(g.map((x) => [x.color, x.tono].filter(Boolean).join(' ')))].filter(Boolean).length ? '. ' + [...new Set(g.map((x) => [x.color, x.tono].filter(Boolean).join(' ')))].filter(Boolean).join(', ') : ''}`, g, abierto)).join('');
    cuerpo = `<div class="pila-chica">${cuerpo}</div>`;
  } else if (filtro.modo === 'ubicaciones') {
    const mapa = new Map();
    for (const r of rs) { const k = r.ubicacion || 'Sin ubicación'; if (!mapa.has(k)) mapa.set(k, []); mapa.get(k).push(r); }
    const claves = [...mapa.keys()].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
    cuerpo = `<div class="pila-chica">${claves.map((k) => grupo(k, '', mapa.get(k), abierto)).join('')}</div>`;
  } else {
    cuerpo = `<div class="lista">${rs.map(tarjetaRollo).join('')}</div>`;
  }
  return `<p class="chico-txt" style="margin:0 2px 8px">${rs.length} ${rs.length === 1 ? 'rollo' : 'rollos'}</p>${cuerpo}`;
}

ruta('/inventario', 'inventario', async (_, q) => {
  if (q.get('q') !== null) filtro.texto = q.get('q');
  const mats = [['todos', 'Todo'], ...Object.entries(L.TIPOS_MATERIAL)];
  const html = `
    <div class="buscador">
      <div class="campo-busca">${ico('buscar')}<input id="buscar" type="search" inputmode="search" placeholder="Buscar por tela, color, tono, código o lugar" value="${esc(filtro.texto)}" autocomplete="off" aria-label="Buscar rollos"></div>
      <div class="segmentos" role="tablist" aria-label="Cómo ver el inventario">${[['rollos', 'Rollos'], ['telas', 'Por tela'], ['ubicaciones', 'Por lugar']].map(([id, t]) => `<button type="button" data-modo="${id}" class="${filtro.modo === id ? 'activo' : ''}" role="tab" aria-selected="${filtro.modo === id}">${t}</button>`).join('')}</div>
      <div class="chips" style="margin-top:10px">${mats.map(([id, t]) => `<button type="button" class="chip ${filtro.material === id ? 'activo' : ''}" data-mat="${id}">${esc(t)}</button>`).join('')}<button type="button" class="chip ${filtro.bajas ? 'activo' : ''}" data-bajas>Incluir bajas</button></div>
    </div>
    <div id="lista-inv">${listaInventario()}</div>`;
  return {
    titulo: 'Inventario', html,
    acciones: `<a class="btn" href="#/registrar">${ico('mas2')}Registrar</a>`,
    despues: (raiz) => {
      const repintar = () => { $('#lista-inv', raiz).innerHTML = listaInventario(); cargarFotos(raiz, D.urlFoto); };
      $('#buscar', raiz).addEventListener('input', (e) => { filtro.texto = e.target.value; repintar(); });
      raiz.addEventListener('click', (e) => {
        const bm = e.target.closest('[data-modo]'); const bt = e.target.closest('[data-mat]'); const bb = e.target.closest('[data-bajas]');
        if (bm) { filtro.modo = bm.dataset.modo; $$('[data-modo]', raiz).forEach((x) => { x.classList.toggle('activo', x === bm); x.setAttribute('aria-selected', x === bm); }); repintar(); }
        if (bt) { filtro.material = bt.dataset.mat; $$('[data-mat]', raiz).forEach((x) => x.classList.toggle('activo', x === bt)); repintar(); }
        if (bb) { filtro.bajas = !filtro.bajas; bb.classList.toggle('activo', filtro.bajas); repintar(); }
      });
      cargarFotos(raiz, D.urlFoto);
    },
  };
});

// =====================================================================
// Registrar / editar rollo
// =====================================================================

function formularioRollo(base, { edicion, soloEntrada }) {
  const f = base || {};
  const hoy = L.hoyISO();
  return `<form class="formulario" id="form-rollo" novalidate>
    <div class="grupo-form"><h2>Fotografías</h2>
      ${campoFoto('fotoEtiqueta', 'Etiqueta del proveedor', f.fotoEtiquetaId)}
      ${campoFoto('fotoTela', 'La tela', f.fotoTelaId)}
    </div>
    <div class="grupo-form"><h2>La tela</h2>
      ${selector({ id: 'tipoMaterial', etiqueta: 'Tipo de material', opciones: Object.entries(L.TIPOS_MATERIAL), valor: f.tipoMaterial || 'principal' })}
      ${campo({ id: 'nombre', etiqueta: 'Nombre de la tela', valor: f.nombre, lista: 'dl-nombres', req: true, ayuda: 'Ejemplo: Magali, Crepé, Satén. Usa siempre el mismo nombre para la misma tela.' })}
      ${campo({ id: 'tipoTela', etiqueta: 'Tipo de tela', valor: f.tipoTela, lista: 'dl-tipos', ayuda: 'Poliéster, algodón, forro…' })}
      ${campo({ id: 'proveedor', etiqueta: 'Proveedor', valor: f.proveedor, lista: 'dl-prov' })}
    </div>
    <div class="grupo-form"><h2>Color</h2>
      <div class="dos-col">${campo({ id: 'color', etiqueta: 'Color', valor: f.color, lista: 'dl-colores' })}${campo({ id: 'tono', etiqueta: 'Tono o variante', valor: f.tono, lista: 'dl-tonos' })}</div>
      <div class="dos-col">${campo({ id: 'estampado', etiqueta: 'Estampado (si aplica)', valor: f.estampado, lista: 'dl-estampados', ayuda: 'Liso, floral, rayas…' })}${campo({ id: 'colorFondo', etiqueta: 'Color de fondo (si aplica)', valor: f.colorFondo })}</div>
    </div>
    <div class="grupo-form"><h2>Medidas</h2>
      <div class="con-unidad">${campo({ id: 'ancho', etiqueta: 'Ancho de la tela', tipo: 'decimal', valor: f.anchoCm ? String(f.anchoCm) : '', req: true })}${selector({ id: 'anchoUnidad', etiqueta: 'Unidad', opciones: [['cm', 'cm'], ['m', 'm']], valor: 'cm' })}</div>
      ${campo({ id: 'metros', etiqueta: 'Metros iniciales', tipo: 'decimal', valor: f.metrosIniciales ? String(f.metrosIniciales) : '', req: true, extra: edicion && !soloEntrada ? 'disabled' : '', ayuda: edicion && !soloEntrada ? 'Este rollo ya tiene movimientos. Para corregir sus metros usa «Ajustar inventario» en la ficha.' : 'Los metros que trae el rollo al llegar.' })}
    </div>
    <div class="grupo-form"><h2>Recepción</h2>
      <div class="dos-col">${campo({ id: 'fechaRecepcion', etiqueta: 'Fecha de recepción', tipo: 'date', valor: f.fechaRecepcion || hoy })}${campo({ id: 'recibio', etiqueta: 'Recibió', valor: f.recibio ?? E.config.recibioPorDefecto ?? '', lista: 'dl-recibio' })}</div>
    </div>
    <div class="grupo-form"><h2>Ubicación en el taller</h2>
      ${campo({ id: 'ubicacion', etiqueta: 'Dónde queda el rollo', valor: f.ubicacion, lista: 'dl-ubic', ayuda: 'Ejemplo: Rack A, nivel 1. Se puede cambiar cuando quieras desde la ficha.' })}
      ${chipsUbicacion('ubicacion')}
    </div>
    <div class="grupo-form"><h2>Observaciones</h2>${areaTexto({ id: 'observaciones', etiqueta: 'Notas (defectos, manchas, tono distinto…)', valor: f.observaciones, filas: 3 })}</div>
    <button type="submit" class="btn ancho" id="guardar">${edicion ? 'Guardar cambios' : 'Guardar rollo y crear QR'}</button>
  </form>
  ${datalist('dl-nombres', valoresUnicos('nombre'))}${datalist('dl-tipos', valoresUnicos('tipoTela'))}${datalist('dl-prov', valoresUnicos('proveedor'))}
  ${datalist('dl-colores', valoresUnicos('color'))}${datalist('dl-tonos', valoresUnicos('tono'))}${datalist('dl-estampados', ['Liso', 'Floral', 'Rayas', 'Cuadros', 'Lunares', ...valoresUnicos('estampado')])}
  ${datalist('dl-recibio', valoresUnicos('recibio'))}${datalist('dl-ubic', ubicacionesActivas())}`;
}

function leerFormulario(raiz) {
  let ancho = L.leerNumero(val(raiz, 'ancho'));
  const unidad = val(raiz, 'anchoUnidad');
  const metros = L.leerNumero(val(raiz, 'metros'));
  const datos = {
    tipoMaterial: val(raiz, 'tipoMaterial'), nombre: val(raiz, 'nombre'), tipoTela: val(raiz, 'tipoTela'), proveedor: val(raiz, 'proveedor'),
    color: val(raiz, 'color'), tono: val(raiz, 'tono'), estampado: val(raiz, 'estampado'), colorFondo: val(raiz, 'colorFondo'),
    fechaRecepcion: val(raiz, 'fechaRecepcion'), recibio: val(raiz, 'recibio'), ubicacion: val(raiz, 'ubicacion'), observaciones: val(raiz, 'observaciones'),
  };
  const errores = [];
  if (!datos.nombre) errores.push('Escribe el nombre de la tela.');
  if (Number.isNaN(ancho) || ancho <= 0) errores.push('Escribe el ancho de la tela con números, por ejemplo 150.');
  const campoMetros = $('#metros', raiz);
  if (!campoMetros.disabled && (Number.isNaN(metros) || metros <= 0)) errores.push('Escribe los metros iniciales con números, por ejemplo 48.5.');
  const anchoCm = unidad === 'm' ? ancho * 100 : ancho;
  datos.anchoCm = L.redondear(anchoCm);
  if (!campoMetros.disabled) datos.metrosIniciales = metros;
  return { datos, errores, unidad, ancho };
}

async function pantallaFormularioRollo({ rollo, igual }) {
  const edicion = !!rollo;
  const movsRollo = edicion ? E.movimientos.filter((x) => x.rolloId === rollo.codigo) : [];
  const soloEntrada = movsRollo.length <= 1;
  const base = rollo || (igual ? { ...igual, fotoTelaId: null, fotoEtiquetaId: null, metrosIniciales: '', observaciones: '', fechaRecepcion: L.hoyISO() } : null);
  return {
    titulo: edicion ? `Editar ${rollo.codigo}` : 'Registrar rollo',
    atras: edicion ? href(rollo.codigo) : '#/inventario',
    html: formularioRollo(base, { edicion, soloEntrada }),
    despues: (raiz) => {
      const blobs = montarFotos(raiz);
      montarDictado(raiz);
      montarChipsUbicacion(raiz);
      cargarFotos(raiz, D.urlFoto);
      $('#form-rollo', raiz).addEventListener('submit', async (e) => {
        e.preventDefault();
        const boton = $('#guardar', raiz);
        await ocupado(boton, async () => {
          const { datos, errores, unidad, ancho } = leerFormulario(raiz);
          if (errores.length) { await aviso('Falta información', errores); return; }
          if ((unidad === 'cm' && ancho < 30) || (unidad === 'm' && ancho > 4)) {
            const ok = await confirmar('¿Revisa el ancho?', [`Escribiste ${ancho} ${unidad} de ancho.`, unidad === 'cm' ? '¿Quizá eran metros? Cámbialo a «m» si es así.' : '¿Quizá eran centímetros? Cámbialo a «cm» si es así.'], { aceptar: 'Está bien, guardar' });
            if (!ok) return;
          }
          if (!datos.ubicacion && !edicion) {
            if (!(await confirmar('Sin ubicación', ['No indicaste dónde queda el rollo. Después será más difícil encontrarlo.'], { aceptar: 'Guardar sin ubicación' }))) return;
          }
          const fotos = { fotoTela: blobs.fotoTela, fotoEtiqueta: blobs.fotoEtiqueta };
          let r;
          if (edicion) {
            if (datos.ubicacion !== (rollo.ubicacion || '')) {
              toast('La ubicación se cambia desde la ficha para que quede en el historial.', 'aviso');
              datos.ubicacion = rollo.ubicacion || '';
            }
            const { ubicacion, ...cambios } = datos;
            r = await D.editarRollo(rollo.codigo, cambios, fotos);
            if (r.ok) for (const id of r.fotosReemplazadas || []) D.olvidarUrlFoto(id);
          } else {
            r = await D.crearRollo(datos, fotos);
          }
          if (!r.ok) { await aviso('No se pudo guardar', r.error); return; }
          await recargar();
          D.pedirPersistencia();
          if (edicion) { toast('Cambios guardados'); irA(href(rollo.codigo)); }
          else irA(`${href(r.codigo)}/guardado`);
        });
      });
    },
  };
}

ruta('/registrar', 'inventario', async (_, q) => {
  const ref = q.get('igual') ? rolloPorCodigo(q.get('igual')) : null;
  return pantallaFormularioRollo({ igual: ref });
});
ruta('/rollo/:codigo/editar', 'inventario', async ({ codigo }) => {
  const r = rolloPorCodigo(codigo);
  if (!r) return noEncontrado(codigo);
  return pantallaFormularioRollo({ rollo: r });
});

ruta('/rollo/:codigo/guardado', 'inventario', async ({ codigo }) => {
  const r = rolloPorCodigo(codigo);
  if (!r) return noEncontrado(codigo);
  const html = `
    <div class="panel pila" style="text-align:center">
      <div class="alerta a-ok" style="text-align:left">${ico('check')}<div><strong>Rollo ${esc(r.codigo)} guardado</strong><span>${esc(r.nombre)}, ${m(r.metrosIniciales)}. Ya puedes imprimir su etiqueta.</span></div></div>
      <div class="qr-grande" aria-label="Código QR del rollo ${esc(r.codigo)}">${qrSvg(urlRollo(r.codigo, E.config))}</div>
      <div><b style="font-size:22px">${esc(r.codigo)}</b><div class="sub">${esc(r.nombre)}${r.ubicacion ? ` — ${esc(r.ubicacion)}` : ''}</div></div>
      <button class="btn ancho" id="b-etq">${ico('imprimir')}Imprimir o descargar etiqueta</button>
      <a class="btn sec ancho" href="${href(r.codigo)}">Ver ficha del rollo</a>
      <a class="btn sec ancho" href="#/registrar?igual=${encodeURIComponent(r.codigo)}">Registrar otro igual</a>
      <a class="btn sec ancho" href="#/registrar">Registrar rollo distinto</a>
    </div>`;
  return { titulo: 'Rollo guardado', atras: '#/inventario', html, despues: (raiz) => { $('#b-etq', raiz).addEventListener('click', () => abrirEtiqueta(r)); } };
});

// =====================================================================
// Ficha del rollo
// =====================================================================

function noEncontrado(codigo) {
  return {
    titulo: 'Rollo no encontrado', atras: '#/inventario',
    html: `<div class="panel vacio"><p><strong>No encontré el rollo ${esc(codigo)} en este teléfono.</strong></p><p>Puede ser un código mal escrito, o que los datos estén en otro teléfono o en otra dirección de la aplicación. Si tienes un respaldo, restáuralo desde Configuración.</p><a class="btn" href="#/inventario?q=${encodeURIComponent(codigo)}">Buscar en el inventario</a><a class="btn sec" href="#/escanear">Escanear otro QR</a></div>`,
  };
}

async function verFoto(id, titulo) {
  const u = await D.urlFoto(id);
  if (!u) return;
  await dialogo({ titulo, html: `<img src="${u}" alt="${esc(titulo)}" style="width:100%;border-radius:12px;display:block">`, aceptar: 'Cerrar', soloAviso: true });
}

ruta('/rollo/:codigo', 'inventario', async ({ codigo }) => {
  const r = rolloPorCodigo(codigo);
  if (!r) return noEncontrado(codigo);
  const t = totales(r.codigo);
  const activo = r.estado === 'activo';
  const movs = ordenarMovs(E.movimientos.filter((x) => x.rolloId === r.codigo));
  const vigentes = reservasDeRollo(r.codigo).filter((x) => x.estado === 'activa' || x.estado === 'entregada');
  const nombreColor = [r.color, r.tono].filter(Boolean).join(', ') || 'Sin color registrado';

  const reservasHtml = vigentes.length ? `<div class="seccion"><h2>Reservas vigentes</h2><div class="pila-chica">${vigentes.map((x) => `
    <div class="panel pila-chica"><div class="item-titulo"><b>${m(x.metros)}</b>${badge(L.ESTADOS_RESERVA[x.estado], x.estado === 'activa' ? 'aviso' : 'info')}</div>
    <div class="sub">${x.pedidoId ? `Pedido <a href="#/pedido/${x.pedidoId}">${esc(numeroPedido(x.pedidoId))}</a>` : 'Sin pedido'}. Reservado el ${fecha(x.fecha)}.</div>
    <div class="fila dos">${x.estado === 'activa' ? `<button class="btn sec chico" data-liberar="${x.id}">Liberar</button>` : ''}<button class="btn chico" data-consumo="${x.id}">Registrar consumo real</button></div></div>`).join('')}</div></div>` : '';

  const html = `
    <div class="panel">
      <div class="ficha-portada">
        <div class="foto-prev" ${r.fotoTelaId ? `data-foto="${r.fotoTelaId}" data-ver="${r.fotoTelaId}"` : ''}>${r.fotoTelaId ? '' : ico('rollo')}</div>
        <div class="pila-chica"><span class="ficha-cod">${esc(r.codigo)}</span><h2>${esc(r.nombre)}</h2><div class="sub">${esc(nombreColor)}</div>
          <div class="badges">${badge(L.TIPOS_MATERIAL[r.tipoMaterial] || 'Material', 'neutro')}${!activo ? badge('Dado de baja', 'peligro') : ''}${r.esDemo ? badge('Dato de prueba', 'info') : ''}</div></div>
      </div>
      <hr class="separador">
      ${activo ? medidor(r, t).replace('class="medidor', 'class="medidor grande') : ''}
      <div class="cifras"><div class="cifra"><b>${L.formatoM(t.disponible)}</b><span><i class="i-disp"></i>Disponible</span></div><div class="cifra"><b>${L.formatoM(t.reservado)}</b><span><i class="i-res"></i>Reservado</span></div><div class="cifra"><b>${L.formatoM(t.fisico)}</b><span><i class="i-fis"></i>Físico</span></div></div>
      <p class="chico-txt" style="margin-top:8px">Entró con ${m(r.metrosIniciales)}. Disponible = físico menos reservado.${t.disponibleCm < 0 ? ' <b style="color:var(--peligro)">Está sobre-reservado.</b>' : ''}</p>
    </div>
    <div class="panel seccion"><div class="sub">Ubicación</div><div class="ubic-grande">${ico('pin')}<span>${esc(r.ubicacion || 'Sin ubicación')}</span></div>
      ${activo ? `<button class="btn sec ancho" id="b-mover" style="margin-top:12px">${ico('mover')}Cambiar ubicación</button>` : ''}</div>
    ${activo ? `<div class="seccion"><h2>Acciones</h2><div class="acciones">
      <button class="btn sec" id="b-ajuste">Ajustar inventario</button><button class="btn sec" id="b-devol">Devolver material</button>
      <button class="btn sec" id="b-directo">Consumo sin pedido</button><button class="btn sec" id="b-etq">Etiqueta QR</button>
      <a class="btn sec" href="${href(r.codigo)}/editar">Editar datos</a><button class="btn peligro-suave" id="b-baja">Dar de baja</button></div></div>` : `<div class="seccion"><div class="alerta a-aviso">${ico('alerta')}<div><strong>Este rollo está dado de baja</strong><span>${esc(r.motivoBaja || '')} ${r.fechaBaja ? `(${fecha(r.fechaBaja)})` : ''}</span></div></div><button class="btn sec ancho" id="b-etq" style="margin-top:10px">Etiqueta QR</button></div>`}
    ${reservasHtml}
    <div class="panel seccion"><h2 style="margin-bottom:12px;font-size:17px">Datos del rollo</h2><dl class="datos">
      <div class="dato"><dt>Ancho</dt><dd>${r.anchoCm ? `${r.anchoCm} cm (${L.formatoM(r.anchoCm / 100)} m)` : '—'}</dd></div>
      <div class="dato"><dt>Tipo de tela</dt><dd>${esc(r.tipoTela || '—')}</dd></div>
      <div class="dato"><dt>Proveedor</dt><dd>${esc(r.proveedor || '—')}</dd></div>
      <div class="dato"><dt>Fecha de entrada</dt><dd>${fecha(r.fechaRecepcion)}</dd></div>
      <div class="dato"><dt>Recibió</dt><dd>${esc(r.recibio || '—')}</dd></div>
      <div class="dato"><dt>Metros iniciales</dt><dd>${m(r.metrosIniciales)}</dd></div>
      <div class="dato"><dt>Estampado</dt><dd>${esc(r.estampado || '—')}</dd></div>
      <div class="dato"><dt>Color de fondo</dt><dd>${esc(r.colorFondo || '—')}</dd></div>
      ${r.observaciones ? `<div class="dato ancho"><dt>Observaciones</dt><dd style="font-weight:500">${esc(r.observaciones)}</dd></div>` : ''}
    </dl>
    ${r.fotoEtiquetaId ? `<hr class="separador"><div class="foto-campo" style="grid-template-columns:96px 1fr"><div class="foto-prev" data-foto="${r.fotoEtiquetaId}" data-ver="${r.fotoEtiquetaId}"></div><div><strong>Etiqueta del proveedor</strong><div class="sub">Toca la foto para verla grande.</div></div></div>` : ''}</div>
    <div class="panel seccion" style="display:flex;gap:14px;align-items:center"><div class="qr-mini">${qrSvg(urlRollo(r.codigo, E.config), { margen: 2 })}</div><div class="pila-chica"><b>Código QR</b><span class="sub">Identifica este rollo con su código ${esc(r.codigo)}. Si cambian los metros o el lugar, la etiqueta sigue sirviendo.</span></div></div>
    <div class="seccion"><h2>Historial de movimientos (${movs.length})</h2><div class="panel historial">${movs.map((x) => filaMovimiento(x)).join('')}</div></div>`;

  return {
    titulo: r.codigo, atras: '#/inventario', html,
    despues: (raiz) => {
      cargarFotos(raiz, D.urlFoto);
      raiz.addEventListener('click', (e) => { const v = e.target.closest('[data-ver]'); if (v) verFoto(Number(v.dataset.ver), 'Foto del rollo ' + r.codigo); });
      $('#b-etq', raiz)?.addEventListener('click', () => abrirEtiqueta(r));
      $('#b-mover', raiz)?.addEventListener('click', () => accionMover(r));
      $('#b-ajuste', raiz)?.addEventListener('click', () => accionAjuste(r));
      $('#b-devol', raiz)?.addEventListener('click', () => accionDevolucion(r));
      $('#b-directo', raiz)?.addEventListener('click', () => accionConsumoDirecto(r));
      $('#b-baja', raiz)?.addEventListener('click', () => accionBaja(r));
      for (const b of $$('[data-liberar]', raiz)) b.addEventListener('click', () => ocupado(b, () => liberarReserva(E.reservas.find((x) => x.id === Number(b.dataset.liberar)))));
      for (const b of $$('[data-consumo]', raiz)) b.addEventListener('click', () => ocupado(b, () => registrarConsumoReal(E.reservas.find((x) => x.id === Number(b.dataset.consumo)))));
    },
  };
});

// ----- Acciones sobre el rollo -----

async function accionMover(r) {
  const html = `<p>Ahora está en: <b>${esc(r.ubicacion || 'sin ubicación')}</b></p>
    ${campo({ id: 'nueva', etiqueta: 'Nueva ubicación', lista: 'dl-ubic2', req: true })}${datalist('dl-ubic2', ubicacionesActivas())}
    ${chipsUbicacion('nueva')}${areaTexto({ id: 'obs', etiqueta: 'Observaciones (opcional)', filas: 2, dictado: false })}`;
  const d = await pedirDatos({ titulo: 'Cambiar ubicación', html, aceptar: 'Mover rollo', montar: montarChipsUbicacion, leer: (el) => (val(el, 'nueva') ? { ok: true, valor: { nueva: val(el, 'nueva'), obs: val(el, 'obs') } } : { ok: false, error: 'Escribe o elige la nueva ubicación.' }) });
  if (!d) return;
  const res = await correr(() => D.moverRollo(r.codigo, d.nueva, d.obs), { exito: `${r.codigo} ahora está en ${d.nueva}` });
  if (res.ok) await refrescar();
}

async function accionAjuste(r) {
  const t = totales(r.codigo);
  const html = `<p>El sistema registra <b>${m(t.fisico)}</b> físicos (${m(t.reservado)} reservados).</p>
    ${campo({ id: 'contado', etiqueta: 'Metros que realmente hay en el rollo', tipo: 'decimal', req: true })}
    ${campo({ id: 'motivo', etiqueta: 'Motivo del ajuste', lista: 'dl-mot', req: true })}${datalist('dl-mot', ['Conteo físico', 'Merma o desperdicio', 'Error de captura', 'Tela con defecto'])}
    ${areaTexto({ id: 'obs', etiqueta: 'Observaciones (opcional)', filas: 2 })}
    <p class="chico-txt">Se guarda como un movimiento «Ajuste de inventario»; el historial anterior no se modifica.</p>`;
  const d = await pedirDatos({ titulo: 'Ajustar inventario', html, aceptar: 'Aplicar ajuste', leer: (el) => {
    const n = L.leerNumero(val(el, 'contado'));
    if (Number.isNaN(n) || n < 0) return { ok: false, error: 'Escribe los metros reales con números, por ejemplo 31.5.' };
    return { ok: true, valor: { contado: n, motivo: val(el, 'motivo'), observaciones: val(el, 'obs') } };
  } });
  if (!d) return;
  const res = await correr((confirmado) => D.ajustarRollo(r.codigo, { ...d, confirmado }), { exito: 'Ajuste registrado' });
  if (res.ok) await refrescar();
}

async function accionDevolucion(r) {
  const html = `${campo({ id: 'metros', etiqueta: 'Metros devueltos al rollo', tipo: 'decimal', req: true })}
    ${campo({ id: 'motivo', etiqueta: 'Motivo', valor: 'Sobrante devuelto al almacén' })}${areaTexto({ id: 'obs', etiqueta: 'Observaciones (opcional)', filas: 2, dictado: false })}
    <p class="chico-txt">Suma estos metros al físico del rollo.</p>`;
  const d = await pedirDatos({ titulo: 'Devolver material', html, aceptar: 'Registrar devolución', leer: (el) => {
    const n = L.leerNumero(val(el, 'metros'));
    return n > 0 ? { ok: true, valor: { metros: n, motivo: val(el, 'motivo'), observaciones: val(el, 'obs') } } : { ok: false, error: 'Escribe los metros devueltos con números.' };
  } });
  if (!d) return;
  const res = await correr((confirmado) => D.devolverRollo(r.codigo, { ...d, confirmado }), { exito: 'Devolución registrada' });
  if (res.ok) await refrescar();
}

async function accionConsumoDirecto(r) {
  const t = totales(r.codigo);
  const html = `<p>Úsalo cuando se gasta tela <b>sin pedido</b> ni reserva (muestras, pruebas). Solo se pueden tomar metros disponibles: <b>${m(t.disponible)}</b>.</p>
    ${campo({ id: 'metros', etiqueta: 'Metros consumidos', tipo: 'decimal', req: true })}${campo({ id: 'motivo', etiqueta: 'Motivo', lista: 'dl-mot3', req: true })}${datalist('dl-mot3', ['Muestra', 'Prueba de tendido', 'Uso interno'])}
    ${areaTexto({ id: 'obs', etiqueta: 'Observaciones (opcional)', filas: 2, dictado: false })}
    <p class="chico-txt">Si la tela es para un pedido, no uses esta opción: reserva el material desde el pedido para no descontarlo dos veces.</p>`;
  const d = await pedirDatos({ titulo: 'Consumo sin pedido', html, aceptar: 'Registrar consumo', leer: (el) => {
    const n = L.leerNumero(val(el, 'metros'));
    if (!(n > 0)) return { ok: false, error: 'Escribe los metros con números.' };
    if (!val(el, 'motivo')) return { ok: false, error: 'Escribe el motivo del consumo.' };
    return { ok: true, valor: { metros: n, motivo: val(el, 'motivo'), observaciones: val(el, 'obs') } };
  } });
  if (!d) return;
  const res = await correr(() => D.consumoDirecto(r.codigo, d), { exito: 'Consumo registrado' });
  if (res.ok) await refrescar();
}

async function accionBaja(r) {
  const t = totales(r.codigo);
  const html = `<p>El rollo <b>${esc(r.codigo)}</b> dejará de aparecer en el inventario activo. Se descontarán sus ${m(t.fisico)} físicos y el historial se conserva.</p>${campo({ id: 'motivo', etiqueta: 'Motivo de la baja', lista: 'dl-mot2', req: true })}${datalist('dl-mot2', ['Rollo terminado', 'Tela dañada', 'Devuelto al proveedor', 'Error de registro'])}`;
  const d = await pedirDatos({ titulo: 'Dar de baja el rollo', html, aceptar: 'Dar de baja', peligro: true, leer: (el) => (val(el, 'motivo') ? { ok: true, valor: val(el, 'motivo') } : { ok: false, error: 'Escribe el motivo de la baja.' }) });
  if (!d) return;
  const res = await correr(() => D.bajaRollo(r.codigo, d), { exito: 'Rollo dado de baja' });
  if (res.ok) await refrescar();
}

// =====================================================================
// Etiquetas QR
// =====================================================================

export async function abrirEtiqueta(r) {
  const opciones = Object.entries(FORMATOS).map(([id, f]) => `<option value="${id}">${esc(f.nombre)}</option>`).join('');
  let formato = '50x30';
  const pintarVista = (el) => { const f = FORMATOS[formato]; $('#vista-etq', el).innerHTML = etiquetaHtml(r, E.config, f); };
  const res = await dialogo({
    titulo: `Etiqueta de ${r.codigo}`,
    html: `<label class="campo"><span class="campo-et">Tamaño</span><select id="fmt">${opciones}</select></label><div class="vista-etiqueta"><div id="vista-etq" style="zoom:1.6"></div></div>
      <button type="button" class="btn sec ancho" id="b-png">${ico('bajar')}Descargar imagen (PNG)</button>
      <p class="chico-txt">El QR contiene solo el código del rollo. Pega la etiqueta en el rollo; si cambian metros o ubicación no hay que imprimir otra.</p>`,
    aceptar: 'Imprimir', cancelar: 'Cerrar',
    montar: (el) => {
      pintarVista(el);
      $('#fmt', el).addEventListener('change', (e) => { formato = e.target.value; pintarVista(el); });
      $('#b-png', el).addEventListener('click', async () => {
        try { descargar(`etiqueta-${r.codigo}.png`, await etiquetaPNG(r, E.config, FORMATOS[formato])); toast('Imagen descargada'); } catch (e) { toast(e.message, 'error'); }
      });
    },
    leer: () => ({ ok: true, valor: formato }),
  });
  if (res) imprimirEtiquetas([r], E.config, res);
}

ruta('/etiquetas', 'mas', async () => {
  const rs = E.rollos.filter((r) => r.estado === 'activo').sort((a, b) => a.codigo.localeCompare(b.codigo));
  const html = rs.length ? `<div class="pila">
    <div class="panel pila"><label class="campo"><span class="campo-et">Tamaño de etiqueta</span><select id="fmt">${Object.entries(FORMATOS).map(([id, f]) => `<option value="${id}">${esc(f.nombre)}</option>`).join('')}</select></label>
      <div class="fila"><button class="btn sec chico" id="todos">Marcar todos</button><button class="btn sec chico" id="ninguno">Quitar marcas</button></div></div>
    <div class="lista">${rs.map((r) => `<label class="item sin-foto" style="grid-template-columns:28px 1fr;align-items:center"><input type="checkbox" data-c="${esc(r.codigo)}"><div class="item-cuerpo"><div class="item-titulo"><b>${esc(r.nombre)}</b><span class="cod">${esc(r.codigo)}</span></div><div class="sub">${esc([r.color, r.tono].filter(Boolean).join(', '))} ${r.ubicacion ? '— ' + esc(r.ubicacion) : ''}</div></div></label>`).join('')}</div>
    <button class="btn ancho" id="imp">${ico('imprimir')}Imprimir etiquetas marcadas</button></div>` : `<div class="panel vacio"><p>Aún no hay rollos activos para etiquetar.</p></div>`;
  return { titulo: 'Etiquetas QR', atras: '#/mas', html, despues: (raiz) => {
    $('#todos', raiz)?.addEventListener('click', () => $$('[data-c]', raiz).forEach((c) => { c.checked = true; }));
    $('#ninguno', raiz)?.addEventListener('click', () => $$('[data-c]', raiz).forEach((c) => { c.checked = false; }));
    $('#imp', raiz)?.addEventListener('click', () => {
      const sel = $$('[data-c]', raiz).filter((c) => c.checked).map((c) => rolloPorCodigo(c.dataset.c)).filter(Boolean);
      if (!sel.length) { toast('Marca al menos un rollo.', 'aviso'); return; }
      imprimirEtiquetas(sel, E.config, $('#fmt', raiz).value);
    });
  } };
});

// =====================================================================
// Escanear QR
// =====================================================================

ruta('/escanear', 'escanear', async () => {
  const hay = soportaEscaner();
  const html = `
    ${hay ? `<div class="visor"><video id="video" muted playsinline></video><div class="marco"></div><div class="nota" id="esc-nota">Apunta al código QR de la etiqueta</div></div>
      <div class="fila" style="margin-top:10px"><button class="btn sec chico" id="b-luz" hidden>Linterna</button></div>` : `<div class="alerta a-aviso">${ico('alerta')}<div><strong>Este navegador no puede leer QR dentro de la app</strong><span>Abre la cámara normal del teléfono, apunta a la etiqueta y toca el enlace: se abrirá la ficha del rollo. O escribe el código aquí abajo.</span></div></div>`}
    <p class="alerta a-peligro" id="esc-error" hidden></p>
    <form class="panel pila seccion" id="form-cod" novalidate><h2 style="font-size:17px">¿Sin cámara? Escribe el código</h2>
      ${campo({ id: 'cod', etiqueta: 'Código del rollo', extra: 'autocapitalize="characters" enterkeyhint="go"', ayuda: 'Ejemplo: ROL-0001' })}
      <button class="btn ancho" type="submit">Abrir rollo</button></form>`;
  return { titulo: 'Escanear QR', html, despues: (raiz) => {
    const abrir = (texto) => {
      const cod = extraerCodigo(texto);
      if (!cod) return false;
      irA(href(rolloPorCodigo(cod)?.codigo || cod));
      return true;
    };
    $('#form-cod', raiz).addEventListener('submit', (e) => { e.preventDefault(); const t = val(raiz, 'cod'); if (!t) return; if (!abrir(t)) toast('Ese código no es válido.', 'aviso'); });
    if (!hay) return;
    let esc_ = null, vivo = true, temporizador = null;
    alSalir(() => { vivo = false; clearTimeout(temporizador); esc_?.detener(); });
    const arrancar = async () => {
      if (!vivo) return;
      esc_ = await iniciarEscaner($('#video', raiz), (raw) => {
        esc_?.detener();
        if (!abrir(raw)) { toast('Ese QR no es de un rollo de este inventario.', 'aviso'); temporizador = setTimeout(arrancar, 1500); }
        else if (navigator.vibrate) navigator.vibrate(60);
      }, (err) => {
        const e = $('#esc-error', raiz);
        e.hidden = false;
        e.textContent = err?.name === 'NotAllowedError' ? 'No hay permiso para usar la cámara. Toca el candado junto a la dirección en Chrome, permite la cámara y vuelve a entrar.' : err?.name === 'NotFoundError' ? 'No se encontró una cámara en este dispositivo.' : `No se pudo iniciar la cámara: ${err?.message || err}`;
      });
      const luz = $('#b-luz', raiz);
      if (luz && esc_?.tieneLinterna()) {
        luz.hidden = false; let on = false;
        luz.onclick = async () => { on = !on; if (!(await esc_.linterna(on))) on = !on; luz.classList.toggle('activo', on); };
      }
    };
    arrancar();
  } };
});
