// corte.js — Entrega del expediente a corte y faltantes que reporta el cortador.
//
// Proceso real del taller: al cortador se le entrega la hoja, el trazo, la prenda de muestra y los pedacitos
// de tela. Los rollos NO salen, no se descuenta nada y los metros comprometidos siguen comprometidos.

import * as L from './logica.js';
import * as D from './db.js';
import { E, faltantesDe, entregasDe, trazosDe, revision, rolloPorCodigo, totales, valoresUnicos } from './estado.js';
import { $, esc, ico, fechaHora, m, dialogo, confirmar, aviso, toast, campo, selector, areaTexto, datalist, val, montarDictado } from './ui.js';
import { refrescar } from './nucleo.js';

const desc = (x) => [x.nombre, x.color, x.tono].filter(Boolean).join(' ') || 'sin nombre';

/** Avisos que conviene ver antes de entregar. No impiden entregar. */
export function avisosAntesDeEntregar(p) {
  const avisos = [];
  if (!trazosDe(p.id).length) avisos.push('No hay trazo registrado.');
  for (const l of revision(p).lineas) {
    if (l.estado === 'sin_material') avisos.push(`Sin tela compatible: ${desc(l.req)}.`);
    else if (l.estado === 'insuficiente') avisos.push(`No alcanza: ${desc(l.req)}.`);
    else if (l.necesarioCm > 0 && l.pendienteCm > 0) avisos.push(`Sin comprometer: ${L.formatoM(l.pendienteCm / 100)} m de ${desc(l.req)}.`);
  }
  const abiertos = faltantesDe(p.id).filter((f) => f.estado === 'abierto').length;
  if (abiertos) avisos.push(`${abiertos} faltante(s) sin resolver.`);
  return avisos;
}

export async function dialogoEntrega(p) {
  if (p.estado === 'finalizado') { await aviso('Pedido finalizado', 'Cambia el estado del pedido si necesitas entregarlo otra vez.'); return false; }
  const cortadores = E.entregas.map((e) => e.cortador);
  const avisos = avisosAntesDeEntregar(p);
  const datos = await dialogo({
    titulo: 'Entregar a corte',
    html: `<div class="folio-linea"><span class="folio">${esc(p.folio)}</span><span>${esc(p.modelo || p.patron)}</span></div>
      ${avisos.length ? `<div class="alerta a-aviso">${ico('alerta')}<div><strong>Revisa antes</strong><span>${avisos.map(esc).join('<br>')}</span></div></div>` : ''}
      <div class="casillas tres">${['Hoja', 'Trazo', 'Muestra', 'Pedacitos'].map((t) => `<div class="casilla mini">${ico('check')}<span>${t}</span></div>`).join('')}</div>
      <p class="chico-txt">Sale el expediente. <b>Los rollos no salen</b> y lo comprometido sigue comprometido.</p>
      ${campo({ id: 'cortador', etiqueta: 'Nombre del cortador', lista: 'dl-cortadores', req: true })}${datalist('dl-cortadores', cortadores)}
      ${areaTexto({ id: 'obs-ent', etiqueta: 'Notas (opcional)', filas: 2 })}`,
    aceptar: 'Confirmar entrega',
    montar: montarDictado,
    leer: (el) => (val(el, 'cortador') ? { ok: true, valor: { cortador: val(el, 'cortador'), observaciones: val(el, 'obs-ent') } } : { ok: false, error: 'Escribe el nombre del cortador.' }),
  });
  if (!datos) return false;
  let r = await D.entregarACorte(p.id, datos);
  if (r.requiereConfirmacion) {
    if (!(await confirmar('Ya se había entregado', r.avisos, { aceptar: 'Registrar otra entrega' }))) return false;
    r = await D.entregarACorte(p.id, { ...datos, repetir: true });
  }
  if (!r.ok) { await aviso('No se registró la entrega', r.error); return false; }
  toast(`Entregado a ${datos.cortador} · ${fechaHora(r.entrega.fecha)}`);
  await refrescar();
  return true;
}

// ---------- Faltantes ----------

export const nombreSolucion = (k) => L.SOLUCIONES_FALTANTE.find((x) => x[0] === k)?.[1] || k;
export const tituloFaltante = (f) => [f.material, [f.tela, f.color, f.tono].filter(Boolean).join(' '), f.forro && `forro ${f.forro}`].filter(Boolean).join(' · ') || f.descripcion || 'Faltante';

const opcionesRollos = () => E.rollos.filter((r) => r.estado === 'activo').map((r) => r.codigo);
const datalistRollos = (id) => `<datalist id="${id}">${E.rollos.filter((r) => r.estado === 'activo').map((r) => `<option value="${esc(r.codigo)}">${esc([r.nombre, r.color, r.tono, r.ubicacion].filter(Boolean).join(' · '))}</option>`).join('')}</datalist>`;
const buscarRollo = (texto) => (texto ? rolloPorCodigo(texto) : null);

export async function dialogoFaltante(p) {
  const reqs = L.requisitos(p);
  const opciones = [...reqs.map((r, i) => [String(i), `${r.material === 'principal' ? '' : `${L.TIPOS_MATERIAL[r.material]}: `}${desc(r)}`]), ['otro', 'Otro material']];
  const relacionados = [...new Set(E.reservas.filter((x) => x.pedidoId === p.id && x.estado !== 'liberada').map((x) => x.rolloId))];
  const datos = await dialogo({
    titulo: 'Reportar faltante',
    html: `<div class="folio-linea"><span class="folio">${esc(p.folio)}</span><span>${esc(p.modelo || p.patron)}</span></div>
      ${selector({ id: 'f-req', etiqueta: '¿Qué falta?', opciones, valor: opciones[0][0] })}
      ${campo({ id: 'f-material', etiqueta: 'Material faltante', lista: 'dl-fmat' })}${datalist('dl-fmat', ['Tela principal', 'Forro', 'Material auxiliar', 'Entretela', 'Cierre', 'Botones', 'Encaje'])}
      <div class="dos-col">${campo({ id: 'f-tela', etiqueta: 'Tela', lista: 'dl-ftela' })}${campo({ id: 'f-forro', etiqueta: 'Forro', lista: 'dl-ftela' })}</div>
      <div class="dos-col">${campo({ id: 'f-color', etiqueta: 'Color' })}${campo({ id: 'f-tono', etiqueta: 'Tono' })}</div>
      <div class="dos-col">${campo({ id: 'f-metros', etiqueta: 'Metros (si se sabe)', tipo: 'decimal' })}${campo({ id: 'f-rollo', etiqueta: 'Rollo relacionado', lista: 'dl-frollo', extra: 'autocapitalize="characters"' })}</div>
      ${datalist('dl-ftela', valoresUnicos('nombre'))}${datalistRollos('dl-frollo')}
      ${relacionados.length ? `<div class="chips">${relacionados.map((c) => `<button type="button" class="chip" data-rollo-rel="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
      ${areaTexto({ id: 'f-desc', etiqueta: 'Qué reportó el cortador', filas: 2 })}
      <label class="interruptor"><input type="checkbox" id="f-incompleto"><span>El corte quedó incompleto</span></label>
      <p class="chico-txt">Fecha y hora se guardan solas.</p>`,
    aceptar: 'Guardar faltante',
    montar: (el) => {
      montarDictado(el);
      const poner = () => {
        const r = reqs[Number(val(el, 'f-req'))];
        $('#f-material', el).value = r ? L.TIPOS_MATERIAL[r.material] : '';
        $('#f-tela', el).value = r && r.material !== 'forro' ? r.nombre : '';
        $('#f-forro', el).value = r && r.material === 'forro' ? r.nombre : '';
        $('#f-color', el).value = r ? r.color : '';
        $('#f-tono', el).value = r ? r.tono : '';
      };
      $('#f-req', el).addEventListener('change', poner);
      if (reqs.length) poner(); else $('#f-req', el).value = 'otro';
      el.addEventListener('click', (e) => { const b = e.target.closest('[data-rollo-rel]'); if (b) $('#f-rollo', el).value = b.dataset.rolloRel; });
    },
    leer: (el) => {
      const metrosTxt = val(el, 'f-metros');
      const metros = metrosTxt === '' ? null : L.leerNumero(metrosTxt);
      if (metrosTxt !== '' && !(metros > 0)) return { ok: false, error: 'Los metros deben ser un número mayor que cero, o déjalo vacío.' };
      const rolloTxt = val(el, 'f-rollo');
      const rollo = buscarRollo(rolloTxt);
      if (rolloTxt && !rollo) return { ok: false, error: `No existe el rollo «${rolloTxt}». Revisa el código o déjalo vacío.` };
      const sel = reqs[Number(val(el, 'f-req'))];
      const v = { tipo: sel?.material || (L.normalizar(val(el, 'f-material')).includes('forro') ? 'forro' : 'auxiliar'), material: val(el, 'f-material'), tela: val(el, 'f-tela'), forro: val(el, 'f-forro'), color: val(el, 'f-color'), tono: val(el, 'f-tono'), metros, rolloId: rollo?.codigo || '', descripcion: val(el, 'f-desc'), corteIncompleto: $('#f-incompleto', el).checked };
      if (!v.material && !v.descripcion) return { ok: false, error: 'Indica qué material falta o descríbelo.' };
      return { ok: true, valor: v };
    },
  });
  if (!datos) return false;
  const r = await D.reportarFaltante(p.id, datos);
  if (!r.ok) { await aviso('No se guardó el faltante', r.error); return false; }
  toast('Faltante registrado');
  await refrescar();
  return true;
}

export async function dialogoResolver(p, f) {
  const entregado = entregasDe(p.id).length > 0;
  const despues = entregado ? 'en_corte' : f.estadoPrevio || 'trazo_realizado';
  const estados = [...new Set([despues, 'en_corte', 'entregado_corte', 'material_reservado', 'trazo_realizado', 'listo_trazo', 'pendiente_material'])].map((e) => [e, L.ESTADOS_PEDIDO.find((x) => x[0] === e)?.[1] || e]);
  const datos = await dialogo({
    titulo: 'Resolver faltante',
    html: `<p><b>${esc(tituloFaltante(f))}</b>${f.metros ? ` · ${m(f.metros)}` : ''}<br><span class="chico-txt">${fechaHora(f.fecha)}</span></p>
      ${selector({ id: 'r-tipo', etiqueta: '¿Cómo se resolvió?', opciones: [['', 'Elige…'], ...L.SOLUCIONES_FALTANTE], valor: '' })}
      ${campo({ id: 'r-rollos', etiqueta: 'Rollos involucrados (opcional)', lista: 'dl-rrollo', ayuda: 'Códigos separados por coma.', extra: 'autocapitalize="characters"' })}
      ${areaTexto({ id: 'r-obs', etiqueta: 'Notas', filas: 2 })}
      <details class="plegable"><summary>Comprometer más metros de un rollo</summary>
        <div class="dos-col">${campo({ id: 'r-c-rollo', etiqueta: 'Rollo', lista: 'dl-rrollo', extra: 'autocapitalize="characters"' })}${campo({ id: 'r-c-metros', etiqueta: 'Metros', tipo: 'decimal', valor: f.metros ? String(f.metros) : '' })}</div>
        <p class="chico-txt" id="r-c-info"></p></details>
      ${selector({ id: 'r-estado', etiqueta: 'El pedido queda en', opciones: estados, valor: despues })}
      ${datalistRollos('dl-rrollo')}`,
    aceptar: 'Marcar resuelto',
    montar: (el) => {
      montarDictado(el);
      $('#r-c-rollo', el).addEventListener('input', () => {
        const r = buscarRollo(val(el, 'r-c-rollo'));
        $('#r-c-info', el).textContent = r ? `${[r.nombre, r.color, r.tono].filter(Boolean).join(' ')} · disponibles ${m(totales(r.codigo).disponible)}` : '';
      });
    },
    leer: (el) => {
      const tipo = val(el, 'r-tipo');
      if (!tipo) return { ok: false, error: 'Elige cómo se resolvió.' };
      const rollos = [];
      for (const t of val(el, 'r-rollos').split(/[,;]+/).map((x) => x.trim()).filter(Boolean)) {
        const r = buscarRollo(t);
        if (!r) return { ok: false, error: `No existe el rollo «${t}».` };
        rollos.push(r.codigo);
      }
      const comprometer = [];
      const cr = val(el, 'r-c-rollo'), cm = val(el, 'r-c-metros');
      if (cr) {
        const r = buscarRollo(cr);
        if (!r) return { ok: false, error: `No existe el rollo «${cr}». Rollos activos: ${opcionesRollos().slice(0, 6).join(', ') || 'ninguno'}.` };
        const n = L.leerNumero(cm);
        if (!(n > 0)) return { ok: false, error: 'Escribe cuántos metros comprometer.' };
        comprometer.push({ codigo: r.codigo, metros: n });
      }
      return { ok: true, valor: { tipo, observaciones: val(el, 'r-obs'), rollos, comprometer, estadoDespues: val(el, 'r-estado') } };
    },
  });
  if (!datos) return false;
  const r = await D.resolverFaltante(f.id, datos);
  if (!r.ok) { await aviso('No se pudo resolver', r.error); return false; }
  toast(r.quedan ? `Resuelto. Quedan ${r.quedan} faltante(s).` : 'Faltante resuelto');
  await refrescar();
  return true;
}
