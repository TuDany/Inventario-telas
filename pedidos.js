// pedidos.js — Pedidos de producción, trazos, validación de materiales, reservas y entrega a corte.

import * as L from './logica.js';
import * as D from './db.js';
import { E, pedidoPorId, trazoPorId, trazosDe, reservasDePedido, reservasDeTrazo, totales, valoresUnicos, rolloPorCodigo } from './estado.js';
import {
  $, $$, esc, ico, fecha, m, badge, toast, confirmar, aviso, correr, ocupado, dialogo,
  campo, selector, areaTexto, datalist, val, montarDictado, badgeEstado, badgePrioridad, textoDias, nombreAprob, tonoAprob, nombreEstado,
} from './ui.js';
import { ruta, irA, refrescar } from './nucleo.js';
import { liberarReserva, registrarConsumoReal, entregarACorte } from './operaciones.js';

const tallasTxt = (ts) => (ts || []).map((t) => `${esc(t.talla)}×${t.piezas}`).join(', ') || '—';
const dc = (n) => L.formatoM(n);

// =====================================================================
// Lista de pedidos
// =====================================================================

const fp = { ver: 'pendientes', orden: 'fecha' };

function tarjetaPedido(p) {
  const d = textoDias(p.fechaEntrega);
  const piezas = L.piezasTotales(p.tallas);
  const tela = [p.telaPrincipal?.nombre, p.telaPrincipal?.color, p.telaPrincipal?.tono].filter(Boolean).join(' ');
  const cerrado = p.estado === 'finalizado';
  return `<a class="item pedido" href="#/pedido/${p.id}"><div class="item-cuerpo">
    <div class="item-titulo"><b>${esc(p.numero)}, ${esc(p.modelo)}</b>${p.esDemo ? badge('Prueba', 'info') : ''}</div>
    <div class="badges">${badgeEstado(p.estado)}${badgePrioridad(p.prioridad)}${cerrado ? '' : badge(d.texto, d.tono)}</div>
    <div class="item-linea"><span>Entrega ${fecha(p.fechaEntrega)}</span><span>${piezas} piezas</span>${tela ? `<span>${esc(tela)}</span>` : ''}${p.requiereForro ? `<span>Forro ${esc(p.forro?.nombre || '')}</span>` : ''}</div></div></a>`;
}

function listaPedidos() {
  let ps = E.pedidos.filter((p) => (fp.ver === 'pendientes' ? p.estado !== 'finalizado' : fp.ver === 'finalizados' ? p.estado === 'finalizado' : true));
  ps = L.ordenarPedidos(ps, fp.orden);
  if (!E.pedidos.length) return `<div class="panel vacio"><p><strong>Todavía no hay pedidos.</strong></p><a class="btn" href="#/pedido/nuevo">Registrar pedido</a></div>`;
  if (!ps.length) return `<div class="panel vacio"><p>No hay pedidos en esta lista.</p></div>`;
  return `<p class="chico-txt" style="margin:0 2px 8px">${ps.length} ${ps.length === 1 ? 'pedido' : 'pedidos'}, ordenados por ${fp.orden === 'fecha' ? 'fecha de entrega y luego prioridad' : 'prioridad y luego fecha de entrega'}</p><div class="lista">${ps.map(tarjetaPedido).join('')}</div>`;
}

ruta('/pedidos', 'pedidos', async () => {
  const html = `<div class="buscador" style="top:56px">
      <div class="segmentos" role="tablist" aria-label="Ordenar pedidos">${[['fecha', 'Por fecha de entrega'], ['prioridad', 'Por prioridad']].map(([id, t]) => `<button type="button" data-orden="${id}" class="${fp.orden === id ? 'activo' : ''}">${t}</button>`).join('')}</div>
      <div class="chips" style="margin-top:10px">${[['pendientes', 'Pendientes'], ['todos', 'Todos'], ['finalizados', 'Finalizados']].map(([id, t]) => `<button type="button" class="chip ${fp.ver === id ? 'activo' : ''}" data-ver="${id}">${t}</button>`).join('')}</div></div>
    <div id="lista-ped">${listaPedidos()}</div>`;
  return {
    titulo: 'Pedidos', html, acciones: `<a class="btn" href="#/pedido/nuevo">${ico('mas2')}Nuevo</a>`,
    despues: (raiz) => raiz.addEventListener('click', (e) => {
      const o = e.target.closest('[data-orden]'); const v = e.target.closest('[data-ver]');
      if (o) { fp.orden = o.dataset.orden; $$('[data-orden]', raiz).forEach((x) => x.classList.toggle('activo', x === o)); }
      if (v) { fp.ver = v.dataset.ver; $$('[data-ver]', raiz).forEach((x) => x.classList.toggle('activo', x === v)); }
      if (o || v) $('#lista-ped', raiz).innerHTML = listaPedidos();
    }),
  };
});

// =====================================================================
// Formulario de pedido
// =====================================================================

function filaTalla(t = { talla: '', piezas: '' }) {
  return `<div class="tallas-fila" data-fila-talla>${campo({ id: `t${Math.random().toString(36).slice(2, 8)}`, etiqueta: 'Talla', valor: t.talla, extra: 'data-t' })}${campo({ id: `p${Math.random().toString(36).slice(2, 8)}`, etiqueta: 'Piezas', tipo: 'number', valor: t.piezas, extra: 'data-p min="0" inputmode="numeric"' })}<button type="button" class="btn sec" data-quitar aria-label="Quitar talla">×</button></div>`;
}

/** Bloque reutilizable de tallas (pedido y trazo). */
function bloqueTallas(tallas, { titulo = 'Tallas y piezas', desdePedido = null } = {}) {
  const filas = tallas?.length ? tallas : [{ talla: '', piezas: '' }];
  return `<div class="grupo-form" id="bloque-tallas"><h2>${esc(titulo)}</h2>
    <div class="pila-chica" id="filas-tallas">${filas.map(filaTalla).join('')}</div>
    <div class="fila"><button type="button" class="btn sec chico" id="b-add-talla">${ico('mas2')}Agregar talla</button>${desdePedido ? `<button type="button" class="btn sec chico" id="b-tallas-pedido">Usar las del pedido</button>` : ''}</div>
    <details><summary style="cursor:pointer;font-weight:600;color:var(--indigo)">Crear varias tallas de una vez</summary><div class="dos-col" style="margin-top:10px">${campo({ id: 'rapido-t', etiqueta: 'Tallas', valor: '', extra: 'placeholder="36 38 40 42 44"' })}${campo({ id: 'rapido-p', etiqueta: 'Piezas por talla', tipo: 'number', valor: '', extra: 'min="0" inputmode="numeric"' })}</div><button type="button" class="btn sec chico" id="b-rapido" style="margin-top:10px">Crear filas</button></details></div>`;
}

function leerTallas(raiz) {
  return $$('[data-fila-talla]', raiz).map((f) => ({ talla: $('[data-t]', f).value.trim(), piezas: Number($('[data-p]', f).value) || 0 })).filter((t) => t.talla);
}

function montarTallas(raiz, { desdePedido = null, alCambiar = null } = {}) {
  const cont = $('#filas-tallas', raiz);
  const poner = (lista) => { cont.innerHTML = (lista.length ? lista : [{ talla: '', piezas: '' }]).map(filaTalla).join(''); alCambiar?.(); };
  $('#b-add-talla', raiz).addEventListener('click', () => { cont.insertAdjacentHTML('beforeend', filaTalla()); cont.lastElementChild.querySelector('input').focus(); });
  cont.addEventListener('click', (e) => { const q = e.target.closest('[data-quitar]'); if (q) { q.closest('[data-fila-talla]').remove(); alCambiar?.(); } });
  cont.addEventListener('input', () => alCambiar?.());
  $('#b-tallas-pedido', raiz)?.addEventListener('click', () => poner(desdePedido.map((t) => ({ ...t }))));
  $('#b-rapido', raiz).addEventListener('click', () => {
    const tallas = val(raiz, 'rapido-t').split(/[\s,;]+/).filter(Boolean);
    const piezas = Number(val(raiz, 'rapido-p'));
    if (!tallas.length) { toast('Escribe las tallas separadas por espacios, por ejemplo 36 38 40.', 'aviso'); return; }
    const actuales = leerTallas(raiz);
    const mapa = new Map(actuales.map((t) => [L.normalizar(t.talla), t]));
    for (const t of tallas) mapa.set(L.normalizar(t), { talla: t, piezas: piezas || mapa.get(L.normalizar(t))?.piezas || 0 });
    poner([...mapa.values()]);
  });
}

const nombresTela = (tipo) => valoresUnicos('nombre', E.rollos.filter((r) => (r.tipoMaterial || 'principal') === tipo));

function formularioPedido(p) {
  const f = p || {};
  const tp = f.telaPrincipal || {}, fo = f.forro || {};
  return `<form class="formulario" id="form-pedido" novalidate>
    <div class="grupo-form"><h2>Pedido</h2>
      <div class="dos-col">${campo({ id: 'numero', etiqueta: 'Número de orden', valor: f.numero, req: true })}${selector({ id: 'prioridad', etiqueta: 'Prioridad', opciones: L.PRIORIDADES, valor: f.prioridad || 'normal' })}</div>
      ${campo({ id: 'modelo', etiqueta: 'Modelo o nombre de la prenda', valor: f.modelo, req: true })}
      <div class="dos-col">${campo({ id: 'fechaRecepcion', etiqueta: 'Fecha de recepción', tipo: 'date', valor: f.fechaRecepcion || L.hoyISO() })}${campo({ id: 'fechaEntrega', etiqueta: 'Fecha de entrega', tipo: 'date', valor: f.fechaEntrega })}</div>
      ${p ? '' : selector({ id: 'estado', etiqueta: 'Estado inicial', opciones: L.ESTADOS_PEDIDO, valor: 'pendiente_revision' })}
    </div>
    ${bloqueTallas(f.tallas)}
    <div class="grupo-form"><h2>Tela principal</h2>
      ${campo({ id: 'tp-nombre', etiqueta: 'Tela', valor: tp.nombre, lista: 'dl-tp', ayuda: 'Elige una tela ya registrada para que la búsqueda de rollos la reconozca.' })}
      <div class="dos-col">${campo({ id: 'tp-color', etiqueta: 'Color', valor: tp.color, lista: 'dl-colores' })}${campo({ id: 'tp-tono', etiqueta: 'Tono', valor: tp.tono, lista: 'dl-tonos', ayuda: 'Si lo dejas vacío, el pedido no exige un tono.' })}</div>
    </div>
    <div class="grupo-form"><h2>Forro</h2>
      <label class="fila" style="gap:12px;cursor:pointer"><input type="checkbox" id="requiereForro" ${f.requiereForro ? 'checked' : ''}><span style="font-weight:600">Este pedido lleva forro</span></label>
      <div id="bloque-forro" ${f.requiereForro ? '' : 'hidden'} class="pila">
        ${campo({ id: 'fo-nombre', etiqueta: 'Forro', valor: fo.nombre, lista: 'dl-fo', ayuda: 'Ejemplo: Magali' })}
        <div class="dos-col">${campo({ id: 'fo-color', etiqueta: 'Color', valor: fo.color, lista: 'dl-colores' })}${campo({ id: 'fo-tono', etiqueta: 'Tono', valor: fo.tono, lista: 'dl-tonos' })}</div>
      </div>
    </div>
    <div class="grupo-form"><h2>Aprobaciones</h2>
      <div class="dos-col">${selector({ id: 'aprobMuestra', etiqueta: 'Muestra', opciones: L.APROBACIONES, valor: f.aprobMuestra || 'no_aplica' })}${selector({ id: 'aprobGraduacion', etiqueta: 'Graduación', opciones: L.APROBACIONES, valor: f.aprobGraduacion || 'no_aplica' })}</div>
    </div>
    <div class="grupo-form"><h2>Observaciones</h2>${areaTexto({ id: 'observaciones', etiqueta: 'Notas del supervisor', valor: f.observaciones, filas: 3 })}</div>
    <button type="submit" class="btn ancho" id="guardar">${p ? 'Guardar cambios' : 'Guardar pedido'}</button>
  </form>${datalist('dl-tp', nombresTela('principal'))}${datalist('dl-fo', nombresTela('forro'))}${datalist('dl-colores', valoresUnicos('color'))}${datalist('dl-tonos', valoresUnicos('tono'))}`;
}

function pantallaFormPedido(p) {
  return {
    titulo: p ? `Editar pedido ${p.numero}` : 'Nuevo pedido', atras: p ? `#/pedido/${p.id}` : '#/pedidos',
    html: formularioPedido(p),
    despues: (raiz) => {
      montarDictado(raiz); montarTallas(raiz);
      $('#requiereForro', raiz).addEventListener('change', (e) => { $('#bloque-forro', raiz).hidden = !e.target.checked; });
      $('#form-pedido', raiz).addEventListener('submit', async (e) => {
        e.preventDefault();
        await ocupado($('#guardar', raiz), async () => {
          const datos = {
            id: p?.id, numero: val(raiz, 'numero'), modelo: val(raiz, 'modelo'), prioridad: val(raiz, 'prioridad'),
            fechaRecepcion: val(raiz, 'fechaRecepcion'), fechaEntrega: val(raiz, 'fechaEntrega'), estado: p ? undefined : val(raiz, 'estado'),
            tallas: leerTallas(raiz),
            telaPrincipal: { nombre: val(raiz, 'tp-nombre'), color: val(raiz, 'tp-color'), tono: val(raiz, 'tp-tono') },
            requiereForro: $('#requiereForro', raiz).checked,
            forro: { nombre: val(raiz, 'fo-nombre'), color: val(raiz, 'fo-color'), tono: val(raiz, 'fo-tono') },
            aprobMuestra: val(raiz, 'aprobMuestra'), aprobGraduacion: val(raiz, 'aprobGraduacion'), observaciones: val(raiz, 'observaciones'),
          };
          if (datos.requiereForro && !datos.forro.nombre) { await aviso('Falta el forro', 'Marcaste que el pedido lleva forro, pero no escribiste cuál. Escríbelo o desmarca la casilla.'); return; }
          if (datos.fechaEntrega && datos.fechaRecepcion && datos.fechaEntrega < datos.fechaRecepcion) {
            if (!(await confirmar('Revisa las fechas', ['La fecha de entrega es anterior a la de recepción.'], { aceptar: 'Guardar así' }))) return;
          }
          const r = await D.guardarPedido(datos);
          if (!r.ok) { await aviso('No se pudo guardar', r.error); return; }
          await refrescar_();
          toast(p ? 'Pedido actualizado' : 'Pedido guardado');
          irA(`#/pedido/${r.id}`);
        });
      });
    },
  };
}
async function refrescar_() { const { recargar } = await import('./estado.js'); await recargar(); }

ruta('/pedido/nuevo', 'pedidos', async () => pantallaFormPedido(null));
ruta('/pedido/:id/editar', 'pedidos', async ({ id }) => { const p = pedidoPorId(id); return p ? pantallaFormPedido(p) : sinPedido(); });

function sinPedido() {
  return { titulo: 'Pedido no encontrado', atras: '#/pedidos', html: `<div class="panel vacio"><p>Ese pedido ya no existe.</p><a class="btn" href="#/pedidos">Ver pedidos</a></div>` };
}

// =====================================================================
// Detalle del pedido
// =====================================================================

function evaluarRequisito(p, material) {
  const req = material === 'principal' ? p.telaPrincipal : p.forro;
  const trazos = trazosDe(p.id).filter((t) => t.material === material);
  const pendienteCm = trazos.reduce((s, t) => s + Math.max(0, L.aCm(L.consumoTrazo(t)) - L.aCm(L.cubiertoPorReservas(E.reservas, t.id))), 0);
  const ancho = Math.max(0, ...trazos.map((t) => t.anchoM * 100));
  return L.evaluarMateriales({ rollos: E.rollos, mapaTot: E.mapaTot, requisito: { tipo: material, nombre: req?.nombre, color: req?.color, tono: req?.tono }, anchoTrazoCm: ancho, metrosNecesarios: pendienteCm / 100 });
}

function lineaMaterial(p, material) {
  const req = material === 'principal' ? p.telaPrincipal : p.forro;
  const rotulo = material === 'principal' ? 'Tela principal' : 'Forro';
  const nombre = [req?.nombre, req?.color, req?.tono].filter(Boolean).join(', ');
  if (!req?.nombre) return `<div class="alerta a-aviso">${ico('alerta')}<div><strong>${rotulo}: sin definir</strong><span>Edita el pedido e indica qué tela necesita.</span></div></div>`;
  const ev = evaluarRequisito(p, material);
  const disp = ev.totalDisponibleCm / 100;
  if (ev.estado === 'sin_material' || ev.estado === 'insuficiente') return `<div class="alerta a-peligro">${ico('alerta')}<div><strong>${rotulo}: ${esc(nombre)}</strong><span>${esc(ev.mensajes.join(' '))}</span></div></div>`;
  const avisos = ev.mensajes.filter((x) => /^Aviso/.test(x));
  return `<div class="alerta a-${avisos.length ? 'aviso' : 'ok'}">${ico(avisos.length ? 'alerta' : 'check')}<div><strong>${rotulo}: ${esc(nombre)}</strong><span>${ev.compatibles.length} ${ev.compatibles.length === 1 ? 'rollo compatible' : 'rollos compatibles'}, ${dc(disp)} m disponibles.${avisos.length ? ' ' + esc(avisos.join(' ')) : ''}</span></div></div>`;
}

function tarjetaTrazo(t, p) {
  const consumo = L.consumoTrazo(t);
  const rs = reservasDeTrazo(t.id).filter((r) => r.estado !== 'liberada');
  const cubierto = L.cubiertoPorReservas(E.reservas, t.id);
  const real = rs.filter((r) => r.estado === 'consumida');
  const faltan = L.redondear(consumo - cubierto);
  const bloqueado = rs.length > 0;
  return `<div class="trazo"><div class="item-titulo"><b>${esc(L.TIPOS_MATERIAL[t.material] || 'Material')}: ${esc(t.telaNombre)}</b>${t.esDemo ? badge('Prueba', 'info') : ''}</div>
    <div class="sub">${esc([t.color, t.tono].filter(Boolean).join(', ') || 'sin color')}. Trazo de ${dc(t.anchoM)} m de ancho × ${dc(t.largoM)} m de largo, ${t.tendidos} ${t.tendidos === 1 ? 'tendido' : 'tendidos'}.</div>
    <div class="sub">Tallas: ${tallasTxt(t.tallas)} (${L.piezasTotales(t.tallas)} piezas)</div>
    <div class="formula num"><b style="font-size:20px">${dc(t.largoM)} × ${t.tendidos} = ${dc(consumo)} m</b> <span class="sub">de consumo estimado</span></div>
    <div class="badges">${cubierto >= consumo && consumo > 0 ? badge(`Reservado completo: ${dc(cubierto)} m`, 'ok') : cubierto > 0 ? badge(`Reservado ${dc(cubierto)} de ${dc(consumo)} m`, 'aviso') : badge('Sin material reservado', 'neutro')}${real.length ? badge(`Consumo real: ${dc(real.reduce((s, r) => s + L.aCm(r.metrosReales), 0) / 100)} m`, 'info') : ''}</div>
    ${t.observaciones ? `<div class="chico-txt">${esc(t.observaciones)}</div>` : ''}
    <div class="fila dos">${faltan > 0 && p.estado !== 'finalizado' ? `<a class="btn chico" href="#/trazo/${t.id}/reservar">Validar y reservar</a>` : ''}${bloqueado ? '' : `<a class="btn sec chico" href="#/trazo/${t.id}/editar">Editar</a><button class="btn peligro-suave chico" data-borrar-trazo="${t.id}">Borrar</button>`}</div></div>`;
}

ruta('/pedido/:id', 'pedidos', async ({ id }) => {
  const p = pedidoPorId(id);
  if (!p) return sinPedido();
  const trazos = trazosDe(p.id);
  const rs = reservasDePedido(p.id).filter((r) => r.estado !== 'liberada');
  const activas = rs.filter((r) => r.estado === 'activa');
  const vivas = rs.filter((r) => r.estado === 'activa' || r.estado === 'entregada');
  const d = textoDias(p.fechaEntrega);
  const cons = L.consumoPedido(trazos);
  const cobertura = L.coberturaTallas(p.tallas, trazos, 'principal');
  const sinTrazoForro = p.requiereForro && !trazos.some((t) => t.material === 'forro');
  const todoCerrado = trazos.length > 0 && rs.length > 0 && vivas.length === 0 && p.estado !== 'finalizado';

  const html = `
    <div class="panel pila-chica">
      <div class="badges">${badgeEstado(p.estado)}${badgePrioridad(p.prioridad)}${p.estado !== 'finalizado' ? badge(d.texto, d.tono) : ''}${p.esDemo ? badge('Dato de prueba', 'info') : ''}</div>
      <h2 style="font-size:22px;letter-spacing:-.02em">${esc(p.modelo)}</h2><div class="sub">Orden ${esc(p.numero)}</div>
      <dl class="datos" style="margin-top:6px"><div class="dato"><dt>Recibido</dt><dd>${fecha(p.fechaRecepcion)}</dd></div><div class="dato"><dt>Entrega</dt><dd>${fecha(p.fechaEntrega)}</dd></div>
      <div class="dato"><dt>Muestra</dt><dd>${badge(nombreAprob(p.aprobMuestra), tonoAprob(p.aprobMuestra))}</dd></div><div class="dato"><dt>Graduación</dt><dd>${badge(nombreAprob(p.aprobGraduacion), tonoAprob(p.aprobGraduacion))}</dd></div></dl>
      ${p.observaciones ? `<p class="sub" style="margin-top:6px">${esc(p.observaciones)}</p>` : ''}
    </div>
    <div class="panel seccion pila-chica"><h2 style="font-size:17px">Estado del pedido</h2>
      <div class="con-unidad" style="grid-template-columns:1fr auto">${selector({ id: 'nuevo-estado', etiqueta: 'Cambiar a', opciones: L.ESTADOS_PEDIDO, valor: p.estado })}<button class="btn" id="b-estado">Cambiar</button></div></div>
    <div class="seccion"><h2>¿Hay tela para este pedido?</h2>${lineaMaterial(p, 'principal')}${p.requiereForro ? lineaMaterial(p, 'forro') : ''}
      ${sinTrazoForro ? `<div class="alerta a-info">${ico('alerta')}<div><strong>Falta el trazo del forro</strong><span>Registra un trazo con material «Forro» para calcular y reservar sus metros.</span></div></div>` : ''}</div>
    <div class="panel seccion"><h2 style="font-size:17px;margin-bottom:8px">Tallas pedidas</h2>
      ${p.tallas.length ? `<table class="tabla-simple"><thead><tr><th>Talla</th><th>Pedidas</th><th>En trazos</th></tr></thead><tbody>${cobertura.map((c) => `<tr><td>${esc(c.talla)}</td><td>${c.pedidas}</td><td>${c.trazadas}${c.falta > 0 && trazos.length ? ` <span class="badge b-aviso">faltan ${c.falta}</span>` : ''}</td></tr>`).join('')}<tr><td><b>Total</b></td><td><b>${L.piezasTotales(p.tallas)}</b></td><td><b>${cobertura.reduce((s, c) => s + c.trazadas, 0)}</b></td></tr></tbody></table>` : '<p class="sub">No se registraron tallas.</p>'}</div>
    <div class="seccion"><h2>Trazos (${trazos.length})<a href="#/trazo/nuevo/${p.id}">Agregar trazo</a></h2>
      ${trazos.length ? `${trazos.map((t) => tarjetaTrazo(t, p)).join('')}
      <div class="panel" style="margin-top:12px"><div class="sub">Consumo estimado total del pedido</div><div class="gran-cifra" style="margin-top:4px"><b style="font-size:30px">${dc(cons.principal)}</b><span>m de tela principal</span></div>${cons.forro ? `<div class="gran-cifra" style="margin-top:4px"><b style="font-size:24px">${dc(cons.forro)}</b><span>m de forro</span></div>` : ''}${cons.auxiliar ? `<div class="gran-cifra" style="margin-top:4px"><b style="font-size:20px">${dc(cons.auxiliar)}</b><span>m de material auxiliar</span></div>` : ''}</div>` : `<div class="panel vacio"><p>Aún no hay trazos. Registra los datos que obtuviste en InvesMark.</p><a class="btn" href="#/trazo/nuevo/${p.id}">Registrar trazo</a></div>`}</div>
    ${rs.length ? `<div class="seccion"><h2>Material reservado</h2><div class="pila-chica">${rs.map((x) => `<div class="panel pila-chica"><div class="item-titulo"><b>${m(x.metros)} del rollo <a href="#/rollo/${encodeURIComponent(x.rolloId)}">${esc(x.rolloId)}</a></b>${badge(L.ESTADOS_RESERVA[x.estado], x.estado === 'activa' ? 'aviso' : x.estado === 'entregada' ? 'info' : 'ok')}</div>
      <div class="sub">${esc(rolloPorCodigo(x.rolloId)?.nombre || '')} ${esc([rolloPorCodigo(x.rolloId)?.color, rolloPorCodigo(x.rolloId)?.tono].filter(Boolean).join(', '))}${rolloPorCodigo(x.rolloId)?.ubicacion ? ` — ${esc(rolloPorCodigo(x.rolloId).ubicacion)}` : ''}</div>
      ${x.estado === 'consumida' ? `<div class="sub">Se usaron <b>${m(x.metrosReales)}</b> de ${m(x.metros)} reservados.</div>` : `<div class="fila dos">${x.estado === 'activa' ? `<button class="btn sec chico" data-liberar="${x.id}">Liberar</button>` : ''}<button class="btn chico" data-consumo="${x.id}">Registrar consumo real</button></div>`}</div>`).join('')}</div>
      ${activas.length ? `<button class="btn cinta ancho" id="b-corte" style="margin-top:12px">Entregar material a corte</button>` : ''}</div>` : ''}
    ${todoCerrado ? `<div class="alerta a-ok seccion">${ico('check')}<div><strong>Todo el consumo está registrado</strong><span>Puedes marcar el pedido como finalizado.</span></div></div><button class="btn ancho" id="b-finalizar" style="margin-top:10px">Marcar como finalizado</button>` : ''}
    <div class="fila dos seccion"><a class="btn sec" href="#/pedido/${p.id}/editar">Editar pedido</a><button class="btn peligro-suave" id="b-borrar">Borrar pedido</button></div>`;

  return {
    titulo: `Pedido ${p.numero}`, atras: '#/pedidos', html,
    despues: (raiz) => {
      $('#b-estado', raiz).addEventListener('click', (e) => ocupado(e.currentTarget, async () => {
        const nuevo = val(raiz, 'nuevo-estado');
        if (nuevo === p.estado) return;
        const r = await D.cambiarEstadoPedido(p.id, nuevo);
        if (!r.ok) { await aviso('No se pudo cambiar el estado', r.error); return; }
        toast(`Estado: ${nombreEstado(nuevo)}`); await refrescar();
      }));
      $('#b-finalizar', raiz)?.addEventListener('click', (e) => ocupado(e.currentTarget, async () => {
        const r = await D.cambiarEstadoPedido(p.id, 'finalizado');
        if (!r.ok) { await aviso('No se pudo finalizar', r.error); return; }
        toast('Pedido finalizado'); await refrescar();
      }));
      $('#b-corte', raiz)?.addEventListener('click', (e) => ocupado(e.currentTarget, () => entregarACorte(p, activas)));
      for (const b of $$('[data-liberar]', raiz)) b.addEventListener('click', () => ocupado(b, () => liberarReserva(E.reservas.find((x) => x.id === Number(b.dataset.liberar)))));
      for (const b of $$('[data-consumo]', raiz)) b.addEventListener('click', () => ocupado(b, () => registrarConsumoReal(E.reservas.find((x) => x.id === Number(b.dataset.consumo)))));
      for (const b of $$('[data-borrar-trazo]', raiz)) b.addEventListener('click', () => ocupado(b, async () => {
        if (!(await confirmar('Borrar trazo', ['Se borrará este trazo y su cálculo de consumo.'], { aceptar: 'Borrar trazo', peligro: true }))) return;
        const r = await D.eliminarTrazo(Number(b.dataset.borrarTrazo));
        if (!r.ok) { await aviso('No se pudo borrar', r.error); return; }
        toast('Trazo borrado'); await refrescar();
      }));
      $('#b-borrar', raiz).addEventListener('click', (e) => ocupado(e.currentTarget, async () => {
        if (!(await confirmar('Borrar pedido', [`Se borrará el pedido ${p.numero} con sus ${trazos.length} trazo(s). Esta acción no se puede deshacer.`], { aceptar: 'Borrar pedido', peligro: true }))) return;
        const r = await D.eliminarPedido(p.id);
        if (!r.ok) { await aviso('No se pudo borrar', r.error); return; }
        const { recargar } = await import('./estado.js'); await recargar();
        toast('Pedido borrado'); irA('#/pedidos');
      }));
    },
  };
});

// =====================================================================
// Formulario de trazo
// =====================================================================

function defaultsMaterial(p, material) {
  if (material === 'principal') return { nombre: p.telaPrincipal?.nombre || '', color: p.telaPrincipal?.color || '', tono: p.telaPrincipal?.tono || '' };
  if (material === 'forro') return { nombre: p.forro?.nombre || '', color: p.forro?.color || '', tono: p.forro?.tono || '' };
  return { nombre: '', color: '', tono: '' };
}

function pantallaFormTrazo(p, t) {
  const edicion = !!t;
  const base = t || { material: 'principal', ...defaultsMaterial(p, 'principal'), anchoM: '', largoM: '', tendidos: '', tallas: p.tallas.map((x) => ({ ...x })), observaciones: '' };
  const html = `<form class="formulario" id="form-trazo" novalidate>
    <div class="alerta a-info">${ico('pedidos')}<div><strong>Pedido ${esc(p.numero)}, ${esc(p.modelo)}</strong><span>Escribe los datos que te dio InvesMark. Si algunas tallas llevan cantidades distintas, registra otro trazo para ellas.</span></div></div>
    <div class="grupo-form"><h2>Material del trazo</h2>
      ${selector({ id: 'material', etiqueta: 'Este trazo es de', opciones: Object.entries(L.TIPOS_MATERIAL), valor: base.material })}
      ${campo({ id: 'telaNombre', etiqueta: 'Tela utilizada', valor: base.telaNombre ?? base.nombre, lista: 'dl-tela-tz', req: true })}
      <div class="dos-col">${campo({ id: 'color', etiqueta: 'Color', valor: base.color, lista: 'dl-colores' })}${campo({ id: 'tono', etiqueta: 'Tono', valor: base.tono, lista: 'dl-tonos' })}</div>
    </div>
    <div class="grupo-form"><h2>Datos del trazo</h2>
      <div class="dos-col">${campo({ id: 'ancho', etiqueta: 'Ancho del trazo (m)', tipo: 'decimal', valor: base.anchoM ? String(base.anchoM) : '', req: true, ayuda: 'Ejemplo: 1.42' })}${campo({ id: 'largo', etiqueta: 'Largo del trazo (m)', tipo: 'decimal', valor: base.largoM ? String(base.largoM) : '', req: true, ayuda: 'Ejemplo: 6.48' })}</div>
      ${campo({ id: 'tendidos', etiqueta: 'Número de tendidos o capas', tipo: 'number', valor: base.tendidos, req: true, extra: 'min="1" step="1" inputmode="numeric"' })}
      <div class="resultado-calculo" aria-live="polite"><span class="sub">Consumo estimado</span><span class="formula" id="formula">Escribe largo y tendidos</span><b id="resultado">0.00 m</b></div>
    </div>
    ${bloqueTallas(base.tallas, { desdePedido: p.tallas })}
    <div class="grupo-form"><h2>Observaciones</h2>${areaTexto({ id: 'observaciones', etiqueta: 'Notas del trazo', valor: base.observaciones, filas: 2 })}</div>
    <button type="submit" class="btn ancho" id="guardar">${edicion ? 'Guardar cambios' : 'Guardar trazo'}</button>
  </form>${datalist('dl-tela-tz', valoresUnicos('nombre'))}${datalist('dl-colores', valoresUnicos('color'))}${datalist('dl-tonos', valoresUnicos('tono'))}`;
  return {
    titulo: edicion ? 'Editar trazo' : 'Nuevo trazo', atras: `#/pedido/${p.id}`, html,
    despues: (raiz) => {
      montarDictado(raiz);
      const calcular = () => {
        const l = L.leerNumero(val(raiz, 'largo')), n = Number(val(raiz, 'tendidos'));
        const ok = l > 0 && n >= 1;
        $('#formula', raiz).textContent = ok ? `${dc(l)} × ${Math.round(n)} ${Math.round(n) === 1 ? 'tendido' : 'tendidos'}` : 'Escribe largo y tendidos';
        $('#resultado', raiz).textContent = ok ? `${dc(L.consumoTrazo({ largoM: l, tendidos: n }))} m` : '0.00 m';
      };
      montarTallas(raiz, { desdePedido: p.tallas });
      for (const id of ['largo', 'tendidos']) $(`#${id}`, raiz).addEventListener('input', calcular);
      calcular();
      let previo = defaultsMaterial(p, base.material);
      $('#material', raiz).addEventListener('change', (e) => {
        const nuevo = defaultsMaterial(p, e.target.value);
        for (const [campoId, k] of [['telaNombre', 'nombre'], ['color', 'color'], ['tono', 'tono']]) {
          const inp = $(`#${campoId}`, raiz);
          if (!inp.value.trim() || L.normalizar(inp.value) === L.normalizar(previo[k])) inp.value = nuevo[k];
        }
        previo = nuevo;
      });
      $('#form-trazo', raiz).addEventListener('submit', async (e) => {
        e.preventDefault();
        await ocupado($('#guardar', raiz), async () => {
          const ancho = L.leerNumero(val(raiz, 'ancho')), largo = L.leerNumero(val(raiz, 'largo')), tend = Number(val(raiz, 'tendidos'));
          const datos = { id: t?.id, pedidoId: p.id, modelo: p.modelo, material: val(raiz, 'material'), telaNombre: val(raiz, 'telaNombre'), color: val(raiz, 'color'), tono: val(raiz, 'tono'), anchoM: ancho, largoM: largo, tendidos: tend, tallas: leerTallas(raiz), observaciones: val(raiz, 'observaciones') };
          const errores = L.validarTrazo(datos);
          if (errores.length) { await aviso('Falta información', errores); return; }
          if (ancho > 3) { if (!(await confirmar('¿Ancho en metros?', [`Escribiste ${ancho} de ancho del trazo. Este campo va en metros (por ejemplo 1.42).`], { aceptar: 'Está bien' }))) return; }
          const r = await D.guardarTrazo(datos);
          if (!r.ok) { await aviso('No se pudo guardar', r.error); return; }
          const { recargar } = await import('./estado.js'); await recargar();
          toast(edicion ? 'Trazo actualizado' : `Trazo guardado: ${dc(L.consumoTrazo(datos))} m`);
          irA(`#/pedido/${p.id}`);
        });
      });
    },
  };
}

ruta('/trazo/nuevo/:pedidoId', 'pedidos', async ({ pedidoId }) => { const p = pedidoPorId(pedidoId); return p ? pantallaFormTrazo(p, null) : sinPedido(); });
ruta('/trazo/:id/editar', 'pedidos', async ({ id }) => {
  const t = trazoPorId(id); const p = t && pedidoPorId(t.pedidoId);
  return t && p ? pantallaFormTrazo(p, t) : sinPedido();
});

// =====================================================================
// Validar materiales y reservar
// =====================================================================

ruta('/trazo/:id/reservar', 'pedidos', async ({ id }) => {
  const t = trazoPorId(id); const p = t && pedidoPorId(t.pedidoId);
  if (!t || !p) return sinPedido();
  const consumo = L.consumoTrazo(t);
  const cubierto = L.cubiertoPorReservas(E.reservas, t.id);
  const falta = L.redondear(consumo - cubierto);
  if (falta <= 0) return { titulo: 'Validar y reservar', atras: `#/pedido/${p.id}`, html: `<div class="alerta a-ok">${ico('check')}<div><strong>Este trazo ya tiene todo su material reservado</strong><span>${dc(cubierto)} m reservados.</span></div></div><a class="btn ancho" href="#/pedido/${p.id}" style="margin-top:12px">Volver al pedido</a>` };

  const ev = L.evaluarMateriales({ rollos: E.rollos, mapaTot: E.mapaTot, requisito: { tipo: t.material, nombre: t.telaNombre, color: t.color, tono: t.tono }, anchoTrazoCm: t.anchoM * 100, metrosNecesarios: falta });
  const c = ev.checks;
  const pasos = [
    ['existe', `Existe la tela «${t.telaNombre}»`],
    ['colorTono', `Color y tono coinciden${t.color || t.tono ? ` (${[t.color, t.tono].filter(Boolean).join(', ')})` : ' (el pedido no exige color ni tono)'}`],
    ['ancho', `El ancho alcanza para el trazo de ${dc(t.anchoM * 100)} cm`],
    ['metros', `Hay metros suficientes: se necesitan ${dc(falta)} m y hay ${dc(ev.totalDisponibleCm / 100)} m disponibles`],
  ];
  let fallo = false;
  const lista = pasos.map(([k, txt]) => {
    const cls = fallo ? 'na' : c[k] ? 'si' : 'no';
    if (!fallo && !c[k]) fallo = true;
    return `<li class="${cls}">${ico(cls === 'si' ? 'check' : cls === 'no' ? 'alerta' : 'mas')}<span>${esc(txt)}</span></li>`;
  }).join('');

  const sel = ev.compatibles.map(({ rollo: r, tot }) => `<div class="sel-rollo" data-rollo="${esc(r.codigo)}" data-disp="${tot.disponibleCm}" data-tono="${esc(L.normalizar(r.tono))}" data-color="${esc(L.normalizar(r.color))}" data-txt="${esc([r.color, r.tono].filter(Boolean).join(', ') || 'sin color')}">
      <input type="checkbox" aria-label="Usar el rollo ${esc(r.codigo)}">
      <div><div class="item-titulo"><b>${esc(r.codigo)}, ${esc([r.color, r.tono].filter(Boolean).join(', ') || r.nombre)}</b></div>
      <div class="sub">${r.anchoCm} cm de ancho. ${esc(r.ubicacion || 'Sin ubicación')}.</div><div class="sub">Disponible <b>${dc(tot.disponible)} m</b> (físico ${dc(tot.fisico)}, reservado ${dc(tot.reservado)})</div></div>
      <div class="asig"><input type="text" inputmode="decimal" placeholder="Metros a reservar" aria-label="Metros a reservar del rollo ${esc(r.codigo)}" disabled><span class="sub">m</span></div></div>`).join('');

  const html = `
    <div class="panel pila-chica"><div class="sub">Pedido ${esc(p.numero)}, ${esc(p.modelo)}</div><h2 style="font-size:20px">${esc(L.TIPOS_MATERIAL[t.material])}: ${esc(t.telaNombre)}</h2>
      <div class="num"><b style="font-size:22px">${dc(consumo)} m</b> <span class="sub">de consumo estimado${cubierto > 0 ? `, ya reservados ${dc(cubierto)} m` : ''}. Por reservar: <b>${dc(falta)} m</b></span></div></div>
    <div class="seccion"><h2>Revisión del material</h2><ul class="pasos">${lista}</ul>
      ${ev.mensajes.filter((x) => !/^Faltan|^No hay rollos|^Hay rollos de esa tela/.test(x) || true).map((x) => `<div class="alerta a-${/^Aviso|Ningún/.test(x) ? 'aviso' : 'peligro'}" style="margin-top:8px">${ico('alerta')}<div><span style="color:var(--tinta)">${esc(x)}</span></div></div>`).join('')}</div>
    ${ev.compatibles.length ? `<div class="seccion"><h2>Elige los rollos</h2><p class="sub" style="margin:-4px 2px 10px">Marca uno o varios. Puedes cambiar los metros de cada uno.</p><div class="pila-chica" id="sel-rollos">${sel}</div>
      <div class="panel seccion" id="resumen-asig" aria-live="polite"></div><div id="aviso-mezcla"></div>
      <button class="btn ancho" id="b-reservar" style="margin-top:12px" disabled>Reservar metros</button></div>` : `<div class="seccion"><button class="btn sec ancho" id="b-detener">Marcar el pedido como «Pendiente de material»</button></div>`}
    ${ev.descartados.length ? `<details class="seccion"><summary style="cursor:pointer;font-weight:650">Rollos que no sirven (${ev.descartados.length})</summary><div style="margin-top:10px">${ev.descartados.map(({ rollo: r, motivos }) => `<div class="descartado"><b>${esc(r.codigo)}, ${esc([r.color, r.tono].filter(Boolean).join(', ') || r.nombre)}</b><br>${esc(motivos.join('. '))}.</div>`).join('')}</div></details>` : ''}
    <a class="btn sec ancho seccion" href="#/pedido/${p.id}">Volver al pedido</a>`;

  return {
    titulo: 'Validar y reservar', atras: `#/pedido/${p.id}`, html,
    despues: (raiz) => {
      $('#b-detener', raiz)?.addEventListener('click', (e) => ocupado(e.currentTarget, async () => {
        const r = await D.cambiarEstadoPedido(p.id, 'pendiente_material');
        if (!r.ok) { await aviso('No se pudo cambiar el estado', r.error); return; }
        toast('El pedido quedó como pendiente de material'); irA(`#/pedido/${p.id}`); await refrescar();
      }));
      const contenedor = $('#sel-rollos', raiz);
      if (!contenedor) return;
      const necesarioCm = L.aCm(falta);
      const filas = $$('.sel-rollo', contenedor);
      const asignadoCm = () => filas.reduce((s, f) => s + (f.classList.contains('marcado') ? Math.max(0, L.aCm(L.leerNumero($('.asig input', f).value) || 0)) : 0), 0);
      const resumen = () => {
        const a = asignadoCm();
        const marcados = filas.filter((f) => f.classList.contains('marcado'));
        const faltaCm = necesarioCm - a;
        $('#resumen-asig', raiz).innerHTML = `<div class="sub">Asignado</div><div class="gran-cifra"><b style="font-size:28px;color:${a > necesarioCm ? 'var(--peligro)' : a === necesarioCm ? 'var(--ok)' : 'var(--tinta)'}">${dc(a / 100)}</b><span>de ${dc(falta)} m${faltaCm > 0 && a > 0 ? `. Faltan ${dc(faltaCm / 100)} m` : faltaCm < 0 ? `. Sobran ${dc(-faltaCm / 100)} m: baja la cantidad` : a === necesarioCm ? '. Completo' : ''}</span></div>`;
        const tonos = new Set(marcados.map((f) => `${f.dataset.color}|${f.dataset.tono}`));
        $('#aviso-mezcla', raiz).innerHTML = tonos.size > 1 ? `<div class="alerta a-aviso" style="margin-top:10px">${ico('alerta')}<div><strong>Estás mezclando rollos de distinto color o tono</strong><span>${esc(marcados.map((f) => `${f.dataset.rollo}: ${f.dataset.txt}`).join('; '))}. Confirma que se pueden usar juntos.</span></div></div>` : '';
        $('#b-reservar', raiz).disabled = !(a > 0 && a <= necesarioCm);
      };
      contenedor.addEventListener('change', (e) => {
        const f = e.target.closest('.sel-rollo'); if (!f) return;
        const caja = $('input[type=checkbox]', f); const inp = $('.asig input', f);
        if (e.target === caja) {
          f.classList.toggle('marcado', caja.checked); inp.disabled = !caja.checked;
          if (caja.checked) { const restante = Math.max(0, necesarioCm - asignadoCm()); inp.value = String(Math.min(Number(f.dataset.disp), restante) / 100); } else inp.value = '';
        }
        resumen();
      });
      contenedor.addEventListener('input', (e) => { if (e.target.matches('.asig input')) resumen(); });
      // Si un solo rollo cubre todo, se propone el que deje menos sobrante (termina primero los rollos empezados).
      const unico = filas.filter((f) => Number(f.dataset.disp) >= necesarioCm).sort((a, b) => Number(a.dataset.disp) - Number(b.dataset.disp))[0];
      if (unico) { const caja = $('input[type=checkbox]', unico); caja.checked = true; caja.dispatchEvent(new Event('change', { bubbles: true })); }
      resumen();
      $('#b-reservar', raiz).addEventListener('click', (e) => ocupado(e.currentTarget, async () => {
        const asignaciones = filas.filter((f) => f.classList.contains('marcado')).map((f) => ({ codigo: f.dataset.rollo, metros: L.leerNumero($('.asig input', f).value) })).filter((x) => x.metros > 0);
        const bad = asignaciones.find((x, i) => Number.isNaN(x.metros) || L.aCm(x.metros) > Number(filas.find((f) => f.dataset.rollo === x.codigo).dataset.disp));
        if (bad) { await aviso('Revisa los metros', `Los metros de ${bad.codigo} no son válidos o superan lo disponible en ese rollo.`); return; }
        const total = asignaciones.reduce((s, x) => s + L.aCm(x.metros), 0);
        const lineas = [`Se reservarán ${dc(total / 100)} m: ${asignaciones.map((x) => `${dc(x.metros)} m de ${x.codigo}`).join(', ')}.`, 'Los metros físicos no cambian; solo dejan de estar disponibles para otros pedidos.'];
        if (total < necesarioCm) lineas.push(`Atención: faltarán ${dc((necesarioCm - total) / 100)} m para completar este trazo.`);
        const marcados = filas.filter((f) => f.classList.contains('marcado'));
        if (new Set(marcados.map((f) => `${f.dataset.color}|${f.dataset.tono}`)).size > 1) lineas.push('Estás mezclando rollos de distinto color o tono.');
        if (!(await confirmar('Reservar material', lineas, { aceptar: 'Reservar' }))) return;
        const r = await correr(() => D.reservarParaTrazo(t.id, asignaciones), { exito: 'Material reservado' });
        if (!r.ok) return;
        const { recargar } = await import('./estado.js'); await recargar();
        irA(`#/pedido/${p.id}`);
      }));
    },
  };
});

// =====================================================================
// Trazos y consumos (vista general)
// =====================================================================

ruta('/trazos', 'mas', async () => {
  const pedidosConTrazos = L.ordenarPedidos(E.pedidos.filter((p) => trazosDe(p.id).length));
  const abiertos = L.ordenarPedidos(E.pedidos.filter((p) => p.estado !== 'finalizado'));
  const html = `
    <div class="panel pila"><h2 style="font-size:17px">Calculadora rápida</h2><p class="sub">Largo del trazo × tendidos = consumo. No guarda nada.</p>
      <div class="dos-col">${campo({ id: 'c-largo', etiqueta: 'Largo (m)', tipo: 'decimal' })}${campo({ id: 'c-tend', etiqueta: 'Tendidos', tipo: 'number', extra: 'min="1" inputmode="numeric"' })}</div>
      <div class="resultado-calculo" aria-live="polite"><span class="formula" id="c-formula">Escribe largo y tendidos</span><b id="c-res">0.00 m</b></div></div>
    <div class="seccion"><h2>Registrar un trazo</h2>${abiertos.length ? `<div class="panel pila">${selector({ id: 'sel-ped', etiqueta: 'Pedido', opciones: abiertos.map((p) => [p.id, `${p.numero}, ${p.modelo}`]) })}<button class="btn ancho" id="b-nuevo-trazo">Registrar trazo para este pedido</button></div>` : `<div class="panel vacio"><p>Primero registra un pedido.</p><a class="btn" href="#/pedido/nuevo">Nuevo pedido</a></div>`}</div>
    <div class="seccion"><h2>Trazos por pedido</h2>${pedidosConTrazos.length ? `<div class="pila">${pedidosConTrazos.map((p) => {
      const tz = trazosDe(p.id); const cons = L.consumoPedido(tz);
      return `<div class="panel"><div class="item-titulo"><a href="#/pedido/${p.id}" style="text-decoration:none;color:inherit"><b>${esc(p.numero)}, ${esc(p.modelo)}</b></a>${badgeEstado(p.estado)}</div>
        <table class="tabla-simple" style="margin-top:6px"><thead><tr><th>Material</th><th>Largo × tend.</th><th>Consumo</th></tr></thead><tbody>${tz.map((t) => `<tr><td>${esc(t.telaNombre)}<div class="chico-txt">${esc(L.TIPOS_MATERIAL[t.material])}</div></td><td>${dc(t.largoM)} × ${t.tendidos}</td><td><b>${dc(L.consumoTrazo(t))} m</b></td></tr>`).join('')}
        <tr><td colspan="2"><b>Total estimado</b></td><td><b>${dc(cons.principal + cons.forro + cons.auxiliar)} m</b></td></tr></tbody></table></div>`;
    }).join('')}</div>` : `<div class="panel vacio"><p>Todavía no hay trazos registrados.</p></div>`}</div>`;
  return { titulo: 'Trazos y consumos', atras: '#/mas', html, despues: (raiz) => {
    const calc = () => {
      const l = L.leerNumero(val(raiz, 'c-largo')), n = Number(val(raiz, 'c-tend'));
      const ok = l > 0 && n >= 1;
      $('#c-formula', raiz).textContent = ok ? `${dc(l)} × ${Math.round(n)}` : 'Escribe largo y tendidos';
      $('#c-res', raiz).textContent = ok ? `${dc(L.consumoTrazo({ largoM: l, tendidos: n }))} m` : '0.00 m';
    };
    $('#c-largo', raiz).addEventListener('input', calc); $('#c-tend', raiz).addEventListener('input', calc);
    $('#b-nuevo-trazo', raiz)?.addEventListener('click', () => irA(`#/trazo/nuevo/${val(raiz, 'sel-ped')}`));
  } };
});
