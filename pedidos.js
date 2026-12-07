// pedidos.js — Lista de pedidos y expediente (lo que abre el QR del pedido).

import * as L from './logica.js';
import * as D from './db.js';
import { E, pedidoPorId, pedidoPorUid, trazosDe, reservasDePedido, reservasDeTrazo, rolloPorCodigo, faltantesDe, entregasDe, muestrasDePedido, muestraPorId, revision, recargar } from './estado.js';
import { $, $$, esc, ico, fecha, fechaHora, m, badge, toast, confirmar, aviso, ocupado, dialogo, selector, val, badgeEstado, tonoEstado, badgePrioridad, textoDias, nombreAprob, tonoAprob, nombreEstado, copiarTexto, cargarFotos, verFoto } from './ui.js';
import { ruta, irA, refrescar } from './nucleo.js';
import { qrSvg } from './qr.js';
import { urlPedido, etiquetaHtml, etiquetaPNG, imprimirEtiquetas, imprimirQR, qrPNG, FORMATOS } from './etiquetas.js';
import { descargar, puedeCompartirArchivos, compartirArchivo } from './exportar.js';
import { liberarReserva, registrarConsumoReal } from './operaciones.js';
import { dialogoEntrega, dialogoFaltante, dialogoResolver, tituloFaltante, nombreSolucion } from './corte.js';
import { sinPedido } from './trazos.js';
import { miniMuestra, elegirMuestra, relacionarConConfirmacion } from './muestras.js';

const dc = (n) => L.formatoM(n);
const tallasTxt = (ts) => (ts || []).map((t) => `${esc(t.talla)}×${t.piezas}`).join(' · ') || '—';
const colorMaterial = (r) => [r.color, r.tono].filter(Boolean).join(' ');
const abiertosDe = (p) => faltantesDe(p.id).filter((f) => f.estado === 'abierto');

// =====================================================================
// Lista
// =====================================================================

export const FILTROS = {
  pendientes: ['Pendientes', (p) => p.estado !== 'finalizado'],
  proximos: ['Por entregar', (p) => { if (p.estado === 'finalizado') return false; const d = L.diasHasta(p.fechaEntrega); return d !== null && d <= (E.config.diasAlerta ?? 3); }],
  listos: ['Para trazo', (p) => p.estado === 'listo_trazo'],
  corte: ['En corte', (p) => p.estado === 'entregado_corte' || p.estado === 'en_corte'],
  faltantes: ['Faltantes', (p) => p.estado !== 'finalizado' && (L.ESTADOS_FALTANTE.includes(p.estado) || abiertosDe(p).length > 0)],
  material: ['Sin material', (p) => p.estado === 'pendiente_material'],
  finalizados: ['Finalizados', (p) => p.estado === 'finalizado'],
  todos: ['Todos', () => true],
};
const fp = { ver: 'pendientes', orden: 'fecha', texto: '' };

export function numeroDias(p) {
  if (p.estado === 'finalizado') return { n: '✓', txt: 'listo', tono: 'neutro' };
  const d = L.diasHasta(p.fechaEntrega);
  if (d === null) return { n: '—', txt: 'sin fecha', tono: 'neutro' };
  if (d < 0) return { n: -d, txt: -d === 1 ? 'día tarde' : 'días tarde', tono: 'peligro' };
  if (d === 0) return { n: 'HOY', txt: 'entrega', tono: 'peligro' };
  return { n: d, txt: d === 1 ? 'día' : 'días', tono: d <= (E.config.diasAlerta ?? 3) ? 'aviso' : 'neutro' };
}

export function casillaPedido(p) {
  const d = numeroDias(p);
  const falt = abiertosDe(p).length;
  return `<a class="casilla pedido t-${tonoEstado(p.estado)}" href="#/pedido/${p.id}">
    <span class="cas-folio">${esc(p.folio)}</span>
    <b class="cas-titulo">${esc(p.modelo || p.patron || 'Sin modelo')}</b>
    <span class="cas-sub">${esc([p.patron && p.modelo ? p.patron : '', p.maquilero].filter(Boolean).join(' · ') || ' ')}</span>
    <span class="cas-nums"><span><b>${L.totalPedido(p)}</b><small>pzs</small></span><span class="n-${d.tono}"><b>${d.n}</b><small>${d.txt}</small></span></span>
    <span class="badges">${badgeEstado(p.estado)}${falt ? badge(`${falt} faltante${falt > 1 ? 's' : ''}`, 'peligro') : ''}${p.prioridad === 'alta' && p.estado !== 'finalizado' ? badge('Urgente', 'peligro') : ''}${p.esDemo ? badge('Prueba', 'info') : ''}</span></a>`;
}

function listaPedidos() {
  if (!E.pedidos.length) return `<div class="panel vacio"><p><strong>Sin pedidos todavía.</strong></p><a class="btn" href="#/pedido/nuevo">${ico('mas2')}Nuevo pedido</a></div>`;
  let ps = E.pedidos.filter(FILTROS[fp.ver][1]);
  ps = L.buscar(ps, fp.texto, L.textoBuscablePedido);
  ps = L.ordenarPedidos(ps, fp.orden);
  if (fp.ver === 'finalizados' || fp.ver === 'todos') ps.sort((a, b) => (a.estado === 'finalizado') - (b.estado === 'finalizado'));
  if (!ps.length) return `<div class="panel vacio"><p>Nada en esta lista.</p></div>`;
  return `<div class="casillas">${ps.map(casillaPedido).join('')}</div>`;
}

ruta('/pedidos', 'pedidos', async (_, q) => {
  if (q.get('ver') && FILTROS[q.get('ver')]) { fp.ver = q.get('ver'); fp.texto = ''; }
  const html = `<div class="buscador">
      <div class="campo-busca">${ico('buscar')}<input id="buscar-ped" type="search" inputmode="search" placeholder="Folio, modelo, patrón, tela, cliente" value="${esc(fp.texto)}" autocomplete="off" aria-label="Buscar pedidos"></div>
      <div class="chips chips-linea">${Object.entries(FILTROS).map(([id, [t, f]]) => `<button type="button" class="chip ${fp.ver === id ? 'activo' : ''}" data-ver="${id}">${t}<i>${E.pedidos.filter(f).length}</i></button>`).join('')}</div>
    </div>
    <div id="lista-ped">${listaPedidos()}</div>
    ${E.pedidos.length > 1 ? `<div class="segmentos" style="margin-top:14px">${[['fecha', 'Por entrega'], ['prioridad', 'Por prioridad']].map(([id, t]) => `<button type="button" data-orden="${id}" class="${fp.orden === id ? 'activo' : ''}">${t}</button>`).join('')}</div>` : ''}`;
  return {
    titulo: 'Pedidos', html, acciones: `<a class="btn" href="#/pedido/nuevo">${ico('mas2')}Nuevo</a>`,
    despues: (raiz) => {
      const repintar = () => { $('#lista-ped', raiz).innerHTML = listaPedidos(); };
      $('#buscar-ped', raiz).addEventListener('input', (e) => { fp.texto = e.target.value; repintar(); });
      raiz.addEventListener('click', (e) => {
        const o = e.target.closest('[data-orden]'); const v = e.target.closest('[data-ver]');
        if (o) { fp.orden = o.dataset.orden; $$('[data-orden]', raiz).forEach((x) => x.classList.toggle('activo', x === o)); repintar(); }
        if (v) { fp.ver = v.dataset.ver; $$('[data-ver]', raiz).forEach((x) => x.classList.toggle('activo', x === v)); repintar(); }
      });
      $('.chips-linea .chip.activo', raiz)?.scrollIntoView({ block: 'nearest', inline: 'center' });
    },
  };
});

// =====================================================================
// QR del pedido
// =====================================================================

export async function abrirQR(p) {
  const url = urlPedido(p.uid, E.config);
  const formatos = Object.entries(FORMATOS).map(([id, f]) => `<option value="${id}">${esc(f.nombre)}</option>`).join('');
  let formato = '50x30';
  const vista = (el) => { $('#vista-etq', el).innerHTML = etiquetaHtml(p, E.config, FORMATOS[formato]); };
  const seguro = (fn) => async () => { try { await fn(); } catch (e) { if (e?.name !== 'AbortError') toast(e.message || 'No se pudo', 'error'); } };
  const r = await dialogo({
    titulo: 'QR del pedido',
    html: `<div class="qr-grande" data-url="${esc(url)}">${qrSvg(url)}</div>
      <div class="folio-centro"><span class="folio grande">${esc(p.folio)}</span><span>${esc([p.modelo, p.patron].filter(Boolean).join(' · '))}</span></div>
      <div class="dos-col"><button type="button" class="btn sec chico" id="q-bajar">${ico('bajar')}Bajar QR</button><button type="button" class="btn sec chico" id="q-imp">${ico('imprimir')}Imprimir QR</button></div>
      <details class="plegable"><summary>Etiqueta con folio y QR</summary>
        <label class="campo"><span class="campo-et">Tamaño</span><select id="fmt">${formatos}</select></label>
        <div class="vista-etiqueta"><div id="vista-etq" style="zoom:1.5"></div></div>
        <div class="dos-col"><button type="button" class="btn sec chico" id="q-etq-bajar">${ico('bajar')}Bajar etiqueta</button><button type="button" class="btn chico" id="q-etq-imp">${ico('imprimir')}Imprimir etiqueta</button></div></details>
      ${puedeCompartirArchivos() ? `<button type="button" class="btn sec chico" id="q-compartir">${ico('compartir')}Compartir etiqueta</button>` : ''}`,
    aceptar: 'Cerrar', soloAviso: true,
    montar: (el) => {
      vista(el);
      $('#fmt', el).addEventListener('change', (e) => { formato = e.target.value; vista(el); });
      $('#q-bajar', el).addEventListener('click', seguro(async () => { descargar(`QR-${p.folio}.png`, await qrPNG(url)); toast('QR descargado'); }));
      $('#q-imp', el).addEventListener('click', () => imprimirQR(url, p.folio));
      $('#q-etq-bajar', el).addEventListener('click', seguro(async () => { descargar(`etiqueta-${p.folio}.png`, await etiquetaPNG(p, E.config, FORMATOS[formato])); toast('Etiqueta descargada'); }));
      $('#q-etq-imp', el).addEventListener('click', () => imprimirEtiquetas([p], E.config, formato));
      $('#q-compartir', el)?.addEventListener('click', seguro(async () => compartirArchivo(`etiqueta-${p.folio}.png`, await etiquetaPNG(p, E.config, FORMATOS[formato]), p.folio)));
    },
  });
  return r;
}

// El QR de un pedido abre esta dirección: se traduce al expediente.
ruta('/p/:uid', 'pedidos', async ({ uid }) => {
  const p = pedidoPorUid(uid);
  if (!p) return sinPedido();
  location.replace(`#/pedido/${p.id}`);
  return null;
});

// =====================================================================
// Expediente
// =====================================================================

const casillaDato = (n, txt, tono = '', destino = '') => `<${destino ? `button type="button" data-ir-a="${destino}"` : 'div'} class="casilla dato-num ${tono ? `n-${tono}` : ''}"><b>${n}</b><span>${txt}</span></${destino ? 'button' : 'div'}>`;
const accion = (id, icono, texto, cls = '') => `<button type="button" class="casilla accion ${cls}" id="${id}">${ico(icono)}<span>${texto}</span></button>`;

const ESTADO_LINEA = {
  comprometido: ['ok', 'Comprometido'], ok: ['info', 'Hay tela'], insuficiente: ['peligro', 'No alcanza'], sin_material: ['peligro', 'Sin tela'], sin_requisito: ['aviso', 'Sin nombre de tela'],
};

function lineaMaterial(p, l) {
  const [tono, txt] = ESTADO_LINEA[l.estado] || ['neutro', l.estado];
  const nombre = [l.req.nombre || 'Sin nombre', colorMaterial(l.req)].filter(Boolean).join(' · ');
  const porComprometer = l.trazos.find((t) => L.aCm(L.consumoTrazo(t)) > L.aCm(L.cubiertoPorReservas(E.reservas, t.id)));
  const disp = l.ev.compatibles.length ? `${l.ev.compatibles.length} ${l.ev.compatibles.length === 1 ? 'rollo' : 'rollos'} · ${dc(l.ev.totalDisponibleCm / 100)} m libres` : '';
  const lugares = [...new Set(l.ev.compatibles.map((c) => c.rollo.ubicacion).filter(Boolean))].slice(0, 3).join(', ');
  const tallasMal = l.trazos.length ? l.cobertura.filter((c) => c.falta > 0) : [];
  return `<div class="material t-${tono}"><div class="material-cab"><div><small>${esc(L.TIPOS_MATERIAL[l.req.material])}</small><b>${esc(nombre)}</b></div>${badge(txt, tono)}</div>
    ${l.necesarioCm > 0 ? `<div class="material-nums"><span><b>${dc(l.necesarioCm / 100)}</b>m necesarios</span><span><b>${dc(l.cubiertoCm / 100)}</b>m comprometidos</span></div>` : '<div class="chico-txt">Sin trazo: aún no se sabe cuántos metros pide.</div>'}
    ${l.estado !== 'comprometido' && disp ? `<div class="chico-txt">${esc(disp)}${lugares ? ` · ${ico('pin')}${esc(lugares)}` : ''}</div>` : ''}
    ${(l.estado === 'insuficiente' || l.estado === 'sin_material') && l.ev.mensajes[0] ? `<div class="material-alerta">${esc(l.ev.mensajes[0])}</div>` : ''}
    ${l.ev.mensajes.filter((x) => /^Aviso/.test(x)).map((x) => `<div class="material-aviso">${esc(x)}</div>`).join('')}
    ${tallasMal.length ? `<div class="material-aviso">Tallas sin trazo: ${tallasMal.map((c) => `${esc(c.talla)} (${c.falta})`).join(', ')}</div>` : ''}
    ${porComprometer && p.estado !== 'finalizado' ? `<a class="btn chico" href="#/trazo/${porComprometer.id}/reservar">Comprometer ${dc((L.aCm(L.consumoTrazo(porComprometer)) - L.aCm(L.cubiertoPorReservas(E.reservas, porComprometer.id))) / 100)} m</a>` : ''}</div>`;
}

/** La tabla como en la hoja: tela y color, una columna por talla, total y cliente. */
export function tablaRenglones(p) {
  if (!p.renglones?.length) return '<p class="sub">Sin renglones.</p>';
  const tallas = L.tallasAgregadas(p.renglones);
  const n = (r, t) => r.tallas.find((x) => L.normalizar(x.talla) === L.normalizar(t.talla))?.piezas || '';
  return `<div class="tabla-scroll"><table class="hoja"><thead><tr><th class="fija">Tela · color</th>${tallas.map((t) => `<th>${esc(t.talla)}</th>`).join('')}<th>Total</th><th>Cliente</th></tr></thead>
    <tbody>${p.renglones.map((r) => `<tr><td class="fija"><b>${esc(r.tela || '—')}</b><small>${esc(colorMaterial(r) || '—')}</small></td>${tallas.map((t) => `<td>${n(r, t)}</td>`).join('')}<td><b>${L.totalRenglon(r)}</b></td><td class="cliente">${esc(r.cliente || '—')}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td class="fija">Total</td>${tallas.map((t) => `<td>${t.piezas}</td>`).join('')}<td><b class="gran-total">${L.totalPedido(p)}</b></td><td></td></tr></tfoot></table></div>`;
}

function tarjetaTrazo(t, p) {
  const consumo = L.consumoTrazo(t);
  const rs = reservasDeTrazo(t.id).filter((r) => r.estado !== 'liberada');
  const cubierto = L.cubiertoPorReservas(E.reservas, t.id);
  const real = rs.filter((r) => r.estado === 'consumida');
  const faltan = L.redondear(consumo - cubierto);
  return `<div class="trazo"><div class="item-titulo"><b>${esc([t.telaNombre, t.color, t.tono].filter(Boolean).join(' '))}</b>${badge(L.TIPOS_MATERIAL[t.material] || 'Material', 'neutro')}</div>
    <div class="formula-grande"><span>${dc(t.largoM)} m × ${t.tendidos}</span><b>${dc(consumo)} m</b></div>
    <div class="sub">Ancho ${dc(t.anchoM)} m · ${tallasTxt(t.tallas)}${t.tallas?.length ? ` · ${L.piezasTotales(t.tallas)} pzs` : ''}</div>
    <div class="badges">${cubierto >= consumo && consumo > 0 ? badge('Comprometido', 'ok') : cubierto > 0 ? badge(`${dc(cubierto)} de ${dc(consumo)} m`, 'aviso') : badge('Sin comprometer', 'neutro')}${real.length ? badge(`Real ${dc(real.reduce((s, r) => s + L.aCm(r.metrosReales), 0) / 100)} m`, 'info') : ''}${t.esDemo ? badge('Prueba', 'info') : ''}</div>
    ${rs.length ? `<div class="chico-txt">Rollos: ${rs.map((r) => `<a href="#/rollo/${encodeURIComponent(r.rolloId)}">${esc(r.rolloId)}</a> (${dc(r.metros)} m)`).join(', ')}</div>` : ''}
    ${t.observaciones ? `<div class="chico-txt">${esc(t.observaciones)}</div>` : ''}
    <div class="fila dos">${faltan > 0 && p.estado !== 'finalizado' ? `<a class="btn chico" href="#/trazo/${t.id}/reservar">Comprometer</a>` : ''}${rs.length ? '' : `<a class="btn sec chico" href="#/trazo/${t.id}/editar">Editar</a><button type="button" class="btn peligro-suave chico" data-borrar-trazo="${t.id}">Borrar</button>`}</div></div>`;
}

function tarjetaCompromiso(x) {
  const r = rolloPorCodigo(x.rolloId);
  return `<div class="panel pila-chica"><div class="item-titulo"><b>${m(x.metros)} · <a href="#/rollo/${encodeURIComponent(x.rolloId)}">${esc(x.rolloId)}</a></b>${badge(L.ESTADOS_RESERVA[x.estado], x.estado === 'consumida' ? 'ok' : 'aviso')}</div>
    <div class="sub">${esc([r?.nombre, r?.color, r?.tono].filter(Boolean).join(' '))}${r?.ubicacion ? ` · ${ico('pin')}${esc(r.ubicacion)}` : ''}</div>
    ${x.estado === 'consumida' ? `<div class="sub">Usados <b>${m(x.metrosReales)}</b></div>` : `<div class="fila dos">${x.estado === 'activa' ? `<button type="button" class="btn sec chico" data-liberar="${x.id}">Liberar</button>` : ''}<button type="button" class="btn chico" data-consumo="${x.id}">Consumo real</button></div>`}</div>`;
}

function bloqueMuestras(p) {
  const ligadas = muestrasDePedido(p);
  const sugeridas = L.coincidenciasMuestra(E.muestras, p.patron, p.modelo).filter((c) => !(p.muestraIds || []).includes(c.muestra.id));
  return `<div class="seccion" id="sec-muestras"><h2>Muestra<button type="button" class="enlace" id="b-ligar">Relacionar</button></h2>
    ${ligadas.length ? `<div class="pila-chica">${ligadas.map((x) => `<div class="panel pila-chica">${miniMuestra(x, `#/muestra/${x.id}`)}<div class="fila dos"><a class="btn sec chico" href="#/muestra/${x.id}">Abrir</a><a class="btn chico" href="#/muestra/${x.id}/imprimir">${ico('imprimir')}Imagen</a><button type="button" class="btn sec chico" data-quitar-muestra="${x.id}">Quitar</button></div></div>`).join('')}</div>` : (sugeridas.length ? '' : `<div class="panel vacio chico"><p>Sin muestra relacionada.</p></div>`)}
    ${sugeridas.length ? `<div class="alerta a-info" style="margin-top:8px">${ico('muestra')}<div><strong>${sugeridas.length === 1 ? 'Hay una muestra que coincide' : `Hay ${sugeridas.length} muestras que coinciden`}</strong><span>Tú decides si se relaciona.</span></div></div><div class="pila-chica" style="margin-top:8px">${sugeridas.map((c) => `<div class="panel pila-chica">${miniMuestra(c.muestra, `#/muestra/${c.muestra.id}`, `Mismo ${c.por.join(' y ')}`)}<button type="button" class="btn chico" data-ligar="${c.muestra.id}">Relacionar</button></div>`).join('')}</div>` : ''}</div>`;
}

ruta('/pedido/:id', 'pedidos', async ({ id }) => {
  const p = pedidoPorId(id);
  if (!p) return sinPedido();
  const trazos = trazosDe(p.id);
  const rs = reservasDePedido(p.id).filter((r) => r.estado !== 'liberada');
  const vivas = rs.filter((r) => r.estado === 'activa' || r.estado === 'entregada');
  const rev = revision(p);
  const cons = L.consumoPedido(trazos);
  const totalCons = (L.aCm(cons.principal) + L.aCm(cons.forro) + L.aCm(cons.auxiliar)) / 100;
  const faltantes = faltantesDe(p.id);
  const abiertos = faltantes.filter((f) => f.estado === 'abierto');
  const cerrados = faltantes.filter((f) => f.estado !== 'abierto');
  const entregas = entregasDe(p.id);
  const d = numeroDias(p);
  const finalizado = p.estado === 'finalizado';

  const html = `
    <div class="panel expediente t-${tonoEstado(p.estado)}">
      <div class="exp-folio"><span class="folio grande">${esc(p.folio)}</span><button type="button" class="btn sec chico" id="b-copiar" aria-label="Copiar folio">${ico('copiar')}</button></div>
      <h2>${esc(p.modelo || 'Sin modelo')}</h2>
      <div class="sub">${esc([p.patron && `Patrón ${p.patron}`, p.maquilero].filter(Boolean).join(' · ') || 'Sin patrón ni maquilero')}</div>
      <div class="badges">${badgeEstado(p.estado)}${p.prioridad !== 'normal' ? badgePrioridad(p.prioridad) : ''}${p.referencia ? badge(`Antes: ${p.referencia}`, 'neutro') : ''}${p.esDemo ? badge('Dato de prueba', 'info') : ''}</div>
    </div>
    ${(p.porConfirmar || []).length ? `<a class="alerta a-aviso" href="#/pedido/${p.id}/editar">${ico('alerta')}<div><strong>Por confirmar (${p.porConfirmar.length})</strong><span>${esc(p.porConfirmar.join('; '))}</span></div></a>` : ''}
    <div class="casillas tres numeros">
      ${casillaDato(L.totalPedido(p), 'piezas', '', 'sec-hoja')}
      ${casillaDato(d.n, d.txt, d.tono)}
      ${casillaDato(rev.lineas.length, rev.lineas.length === 1 ? 'material' : 'materiales', rev.faltan.length && !finalizado ? 'peligro' : '', 'sec-mat')}
      ${casillaDato(trazos.length, trazos.length === 1 ? 'trazo' : 'trazos', '', 'sec-trazos')}
      ${casillaDato(totalCons ? dc(totalCons) : '—', 'm estimados', '', 'sec-trazos')}
      ${casillaDato(abiertos.length, 'faltantes', abiertos.length ? 'peligro' : '', abiertos.length ? 'sec-falt' : '')}
    </div>
    <div class="casillas tres acciones-exp">
      ${accion('b-entregar', 'tijeras', 'Entregar a corte', 'principal')}
      ${accion('b-faltante', 'alerta', 'Reportar faltante')}
      ${accion('b-qr', 'qr', 'QR')}
      ${accion('b-trazo', 'trazo', 'Nuevo trazo')}
      ${accion('b-muestra', 'muestra', 'Muestra')}
      ${accion('b-editar', 'editar', 'Editar')}
    </div>
    ${entregas.length && !abiertos.length && p.estado === 'entregado_corte' ? `<button type="button" class="btn sec ancho" data-estado="en_corte" style="margin-top:10px">Marcar «En corte»</button>` : ''}
    ${abiertos.length ? `<div class="seccion" id="sec-falt"><h2>Faltantes abiertos</h2>${abiertos.map((f) => `<div class="material t-peligro"><div class="material-cab"><div><small>${fechaHora(f.fecha)}</small><b>${esc(tituloFaltante(f))}</b></div>${f.metros ? badge(`${dc(f.metros)} m`, 'peligro') : badge('Metros ?', 'aviso')}</div>${f.descripcion ? `<div class="sub">${esc(f.descripcion)}</div>` : ''}${f.rolloId ? `<div class="chico-txt">Rollo <a href="#/rollo/${encodeURIComponent(f.rolloId)}">${esc(f.rolloId)}</a></div>` : ''}<button type="button" class="btn chico" data-resolver="${f.id}">Resolver</button></div>`).join('')}</div>` : ''}
    <div class="seccion" id="sec-mat"><h2>Materiales</h2>${rev.lineas.length ? rev.lineas.map((l) => lineaMaterial(p, l)).join('') : '<div class="panel vacio chico"><p>Edita el pedido y anota las telas.</p></div>'}
      ${rev.sueltos.length ? `<div class="alerta a-aviso">${ico('alerta')}<div><strong>${rev.sueltos.length} trazo(s) no coinciden con la hoja</strong><span>${esc(rev.sueltos.map((t) => [t.telaNombre, t.color, t.tono].filter(Boolean).join(' ')).join(', '))}</span></div></div>` : ''}</div>
    <div class="panel seccion" id="sec-hoja"><h2 class="tit">Hoja</h2>${tablaRenglones(p)}
      ${p.materiales?.length ? `<div class="chico-txt" style="margin-top:8px">${p.materiales.map((x) => `${esc(L.TIPOS_MATERIAL[x.tipo])}: ${esc([x.tela, x.color, x.tono].filter(Boolean).join(' '))}`).join(' · ')}</div>` : ''}</div>
    <div class="seccion" id="sec-trazos"><h2>Trazos<a href="#/trazo/nuevo/${p.id}">Agregar</a></h2>
      ${trazos.length ? `${trazos.map((t) => tarjetaTrazo(t, p)).join('')}<div class="panel resumen-consumo"><span><b>${dc(cons.principal)}</b>m tela</span><span><b>${dc(cons.forro)}</b>m forro</span>${cons.auxiliar ? `<span><b>${dc(cons.auxiliar)}</b>m auxiliar</span>` : ''}<span class="total"><b>${dc(totalCons)}</b>m total</span></div>` : '<div class="panel vacio chico"><p>Sin trazos.</p></div>'}</div>
    ${rs.length ? `<div class="seccion"><h2>Tela comprometida</h2><div class="pila-chica">${rs.map(tarjetaCompromiso).join('')}</div></div>` : ''}
    ${bloqueMuestras(p)}
    ${entregas.length ? `<div class="seccion"><h2>Entregas a corte</h2><div class="panel historial">${[...entregas].reverse().map((x) => `<div class="mov mov-entrega"><span class="mov-punto"></span><div><div class="mov-tipo">${esc(x.cortador)}</div><div class="mov-det">${fechaHora(x.fecha)}${x.observaciones ? ` · ${esc(x.observaciones)}` : ''}</div><div class="mov-det">Salió el expediente; los rollos no.</div></div><div></div></div>`).join('')}</div></div>` : ''}
    ${cerrados.length ? `<details class="seccion plegable"><summary>Faltantes resueltos (${cerrados.length})</summary><div class="panel historial">${cerrados.map((f) => `<div class="mov mov-devolucion"><span class="mov-punto"></span><div><div class="mov-tipo">${esc(tituloFaltante(f))}</div><div class="mov-det">Reportado ${fechaHora(f.fecha)}${f.metros ? ` · ${dc(f.metros)} m` : ''}</div><div class="mov-det">${esc(nombreSolucion(f.resolucion?.tipo))} · ${fechaHora(f.resolucion?.fecha)}${f.resolucion?.rollos?.length ? ` · ${esc(f.resolucion.rollos.join(', '))}` : ''}</div>${f.resolucion?.observaciones ? `<div class="mov-det">${esc(f.resolucion.observaciones)}</div>` : ''}</div><div></div></div>`).join('')}</div></details>` : ''}
    <div class="panel seccion"><h2 class="tit">Datos</h2><dl class="datos">
      <div class="dato"><dt>No. corte</dt><dd>${esc(p.folio)}</dd></div><div class="dato"><dt>Maquilero</dt><dd>${esc(p.maquilero || '—')}</dd></div>
      <div class="dato"><dt>Recibido</dt><dd>${fecha(p.fechaRecepcion)}</dd></div><div class="dato"><dt>Entrega</dt><dd>${fecha(p.fechaEntrega)}${finalizado ? '' : ` · ${esc(textoDias(p.fechaEntrega).texto.toLowerCase())}`}</dd></div>
      <div class="dato"><dt>Muestra</dt><dd>${badge(nombreAprob(p.aprobMuestra), tonoAprob(p.aprobMuestra))}</dd></div><div class="dato"><dt>Graduación</dt><dd>${badge(nombreAprob(p.aprobGraduacion), tonoAprob(p.aprobGraduacion))}</dd></div>
      ${p.descripcion ? `<div class="dato ancho"><dt>Descripción</dt><dd>${esc(p.descripcion)}</dd></div>` : ''}
      ${p.observaciones ? `<div class="dato ancho"><dt>Observaciones</dt><dd>${esc(p.observaciones)}</dd></div>` : ''}
    </dl></div>
    ${p.fotoHojaId ? `<div class="panel seccion foto-hoja"><button type="button" class="foto-prev grande" data-mini="${p.fotoHojaId}" id="b-foto-hoja" aria-label="Ver foto original de la hoja"></button><div><b>Foto original de la hoja</b><div class="sub">Toca para verla o bajarla.</div>${(p.fotosHojaAnteriores || []).map((f, i) => `<button type="button" class="enlace" data-hoja-ant="${f}">Foto anterior ${i + 1}</button>`).join(' ')}</div></div>` : ''}
    <div class="panel seccion pila-chica"><h2 class="tit">Estado</h2><div class="con-boton">${selector({ id: 'nuevo-estado', etiqueta: 'Cambiar a', opciones: L.ESTADOS_PEDIDO, valor: p.estado })}<button type="button" class="btn" id="b-estado">Cambiar</button></div></div>
    ${finalizado ? '' : `<button type="button" class="btn sec ancho seccion" id="b-finalizar">${ico('check')}Finalizar pedido</button>${vivas.length || abiertos.length ? `<p class="chico-txt" style="margin:6px 2px 0">Para finalizar: ${[vivas.length ? `registra el consumo real o libera ${vivas.length} compromiso(s)` : '', abiertos.length ? `resuelve ${abiertos.length} faltante(s)` : ''].filter(Boolean).join(' y ')}.</p>` : ''}`}
    <details class="seccion plegable"><summary>Historial</summary><div class="panel historial">${[...(p.historialEstados || [])].reverse().map((h) => `<div class="mov"><span class="mov-punto"></span><div><div class="mov-tipo">${esc(nombreEstado(h.estado))}</div><div class="mov-det">${fechaHora(h.fecha)}${h.nota ? ` · ${esc(h.nota)}` : ''}</div></div><div></div></div>`).join('')}</div></details>
    <button type="button" class="btn peligro-suave ancho seccion" id="b-borrar">${ico('basura')}Borrar pedido</button>`;

  return {
    titulo: p.folio, atras: '#/pedidos', html,
    despues: (raiz) => {
      cargarFotos(raiz);
      const cambiar = async (estado) => {
        if (estado === p.estado) return;
        if (estado === 'finalizado' && !(await confirmar('Finalizar pedido', [`${p.folio} quedará como terminado.`, 'Confirma solo si el corte está completo.'], { aceptar: 'Sí, finalizar' }))) return;
        const r = await D.cambiarEstadoPedido(p.id, estado);
        if (!r.ok) { await aviso('No se pudo cambiar el estado', r.error); return; }
        toast(`Estado: ${nombreEstado(estado)}`); await refrescar();
      };
      const al = (sel, fn) => { const b = $(sel, raiz); b?.addEventListener('click', () => ocupado(b, fn)); };
      const todos = (sel, fn) => { for (const b of $$(sel, raiz)) b.addEventListener('click', () => ocupado(b, () => fn(b))); };
      al('#b-copiar', () => copiarTexto(p.folio));
      al('#b-entregar', () => dialogoEntrega(p));
      al('#b-faltante', () => dialogoFaltante(p));
      al('#b-qr', () => abrirQR(p));
      al('#b-trazo', () => irA(`#/trazo/nuevo/${p.id}`));
      al('#b-editar', () => irA(`#/pedido/${p.id}/editar`));
      const relacionar = async () => { const idm = await elegirMuestra(p); if (idm && (await relacionarConConfirmacion(p, muestraPorId(idm)))) await refrescar(); };
      al('#b-muestra', async () => {
        const ligadas = muestrasDePedido(p);
        if (ligadas.length === 1) irA(`#/muestra/${ligadas[0].id}`);
        else if (ligadas.length) $('#sec-muestras', raiz).scrollIntoView({ behavior: 'smooth' });
        else await relacionar();
      });
      al('#b-ligar', relacionar);
      todos('[data-ligar]', async (b) => { if (await relacionarConConfirmacion(p, muestraPorId(b.dataset.ligar))) await refrescar(); });
      todos('[data-quitar-muestra]', async (b) => {
        if (!(await confirmar('Quitar relación', ['La muestra no se borra; solo deja de estar ligada a este pedido.'], { aceptar: 'Quitar' }))) return;
        const r = await D.relacionarMuestra(p.id, Number(b.dataset.quitarMuestra), false);
        if (!r.ok) { await aviso('No se pudo', r.error); return; }
        await refrescar();
      });
      todos('[data-resolver]', (b) => dialogoResolver(p, E.faltantes.find((f) => f.id === Number(b.dataset.resolver))));
      todos('[data-estado]', (b) => cambiar(b.dataset.estado));
      al('#b-estado', () => cambiar(val(raiz, 'nuevo-estado')));
      al('#b-finalizar', () => cambiar('finalizado'));
      al('#b-foto-hoja', () => verFoto(p.fotoHojaId, `Hoja ${p.folio}`, `hoja-${p.folio}.jpg`));
      todos('[data-hoja-ant]', (b) => verFoto(Number(b.dataset.hojaAnt), `Hoja anterior ${p.folio}`, `hoja-anterior-${p.folio}.jpg`));
      todos('[data-liberar]', (b) => liberarReserva(E.reservas.find((x) => x.id === Number(b.dataset.liberar))));
      todos('[data-consumo]', (b) => registrarConsumoReal(E.reservas.find((x) => x.id === Number(b.dataset.consumo))));
      todos('[data-borrar-trazo]', async (b) => {
        if (!(await confirmar('Borrar trazo', ['Se borra el trazo y su cálculo.'], { aceptar: 'Borrar', peligro: true }))) return;
        const r = await D.eliminarTrazo(Number(b.dataset.borrarTrazo));
        if (!r.ok) { await aviso('No se pudo borrar', r.error); return; }
        toast('Trazo borrado'); await refrescar();
      });
      raiz.addEventListener('click', (e) => { const b = e.target.closest('[data-ir-a]'); if (b?.dataset.irA) $(`#${b.dataset.irA}`, raiz)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      al('#b-borrar', async () => {
        if (!(await confirmar('Borrar pedido', [`Se borra ${p.folio} y sus ${trazos.length} trazo(s).`, 'El folio no se volverá a usar. No se puede deshacer.'], { aceptar: 'Borrar pedido', peligro: true }))) return;
        const r = await D.eliminarPedido(p.id);
        if (!r.ok) { await aviso('No se puede borrar', r.error); return; }
        await recargar();
        toast('Pedido borrado'); irA('#/pedidos');
      });
    },
  };
});
