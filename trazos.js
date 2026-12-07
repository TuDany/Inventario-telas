// trazos.js — Trazos (datos de InvesMark), revisión de materiales y compromiso de metros.

import * as L from './logica.js';
import * as D from './db.js';
import { E, pedidoPorId, trazoPorId, trazosDe, revision, valoresUnicos, recargar } from './estado.js';
import { $, $$, esc, ico, badge, toast, confirmar, aviso, correr, ocupado, campo, selector, areaTexto, datalist, val, montarDictado, badgeEstado } from './ui.js';
import { ruta, irA, refrescar } from './nucleo.js';

const dc = (n) => L.formatoM(n);
const nombreReq = (r) => [r.nombre, r.color, r.tono].filter(Boolean).join(' ') || 'Sin nombre';

export function sinPedido() {
  return { titulo: 'Pedido no encontrado', atras: '#/pedidos', html: `<div class="panel vacio"><p>Ese pedido no está en este teléfono.</p><a class="btn" href="#/pedidos">Ver pedidos</a><a class="btn sec" href="#/escanear">Escanear otro QR</a></div>` };
}

// ---------- Tallas del trazo ----------

function filaTalla(t = { talla: '', piezas: '' }) {
  const n = Math.random().toString(36).slice(2, 8);
  return `<div class="talla-celda" data-fila-talla><input aria-label="Talla" class="talla-nom" id="t${n}" data-t value="${esc(t.talla)}" placeholder="Talla" autocomplete="off"><input aria-label="Piezas" id="p${n}" data-p type="number" min="0" inputmode="numeric" value="${esc(t.piezas)}" placeholder="0"><button type="button" class="talla-x" data-quitar aria-label="Quitar talla">×</button></div>`;
}
const leerTallas = (raiz) => $$('[data-fila-talla]', raiz).map((f) => ({ talla: $('[data-t]', f).value.trim(), piezas: Number($('[data-p]', f).value) || 0 })).filter((t) => t.talla && t.piezas > 0);

// ---------- Formulario de trazo ----------

function pantallaFormTrazo(p, t) {
  const edicion = !!t;
  const reqs = L.requisitos(p);
  const rev = revision(p);
  const inicial = rev.lineas.find((l) => !l.trazos.length)?.req || reqs[0];
  const base = t || { material: inicial?.material || 'principal', telaNombre: inicial?.nombre || '', color: inicial?.color || '', tono: inicial?.tono || '', anchoM: '', largoM: '', tendidos: '', tallas: (inicial?.tallas || p.tallas || []).map((x) => ({ ...x })), observaciones: '' };
  const html = `<form class="formulario" id="form-trazo" novalidate>
    <div class="folio-linea"><span class="folio">${esc(p.folio)}</span><span>${esc([p.modelo, p.patron].filter(Boolean).join(' · '))}</span></div>
    ${reqs.length ? `<div class="grupo-form"><h2>Material</h2><div class="chips">${reqs.map((r, i) => `<button type="button" class="chip ${!edicion && r === inicial ? 'activo' : ''}" data-req="${i}">${esc(r.material === 'principal' ? '' : `${L.TIPOS_MATERIAL[r.material]}: `)}${esc(nombreReq(r))}</button>`).join('')}</div></div>` : ''}
    <div class="grupo-form">
      ${selector({ id: 'material', etiqueta: 'Este trazo es de', opciones: Object.entries(L.TIPOS_MATERIAL), valor: base.material })}
      ${campo({ id: 'telaNombre', etiqueta: 'Tela o forro utilizado', valor: base.telaNombre, lista: 'dl-tela-tz', req: true })}
      <div class="dos-col">${campo({ id: 'color', etiqueta: 'Color', valor: base.color, lista: 'dl-colores' })}${campo({ id: 'tono', etiqueta: 'Tono', valor: base.tono, lista: 'dl-tonos' })}</div>
    </div>
    <div class="grupo-form"><h2>InvesMark</h2>
      <div class="dos-col">${campo({ id: 'largo', etiqueta: 'Largo (m)', tipo: 'decimal', valor: base.largoM ? String(base.largoM) : '', req: true, extra: 'placeholder="6.48"' })}${campo({ id: 'ancho', etiqueta: 'Ancho (m)', tipo: 'decimal', valor: base.anchoM ? String(base.anchoM) : '', req: true, extra: 'placeholder="1.42"' })}</div>
      ${campo({ id: 'tendidos', etiqueta: 'Tendidos o capas', tipo: 'number', valor: base.tendidos, req: true, extra: 'min="1" step="1" inputmode="numeric"' })}
      <div class="resultado-calculo" aria-live="polite"><span class="formula" id="formula">Largo × tendidos</span><b id="resultado">0.00 m</b></div>
    </div>
    <div class="grupo-form"><h2>Tallas del trazo <span class="contador" id="piezas">0 pzs</span></h2>
      <div class="chips" id="grupos"></div>
      <div class="tallas-grid" id="filas-tallas">${(base.tallas?.length ? base.tallas : [{ talla: '', piezas: '' }]).map(filaTalla).join('')}</div>
      <div class="fila"><button type="button" class="btn sec chico" id="b-add-talla">${ico('mas2')}Talla</button></div>
    </div>
    <div class="grupo-form">${areaTexto({ id: 'observaciones', etiqueta: 'Notas', valor: base.observaciones, filas: 2 })}</div>
    <button type="submit" class="btn ancho" id="guardar">${edicion ? 'Guardar cambios' : 'Guardar trazo'}</button>
  </form>${datalist('dl-tela-tz', valoresUnicos('nombre'))}${datalist('dl-colores', valoresUnicos('color'))}${datalist('dl-tonos', valoresUnicos('tono'))}`;

  return {
    titulo: edicion ? 'Editar trazo' : 'Nuevo trazo', atras: `#/pedido/${p.id}`, html,
    despues: (raiz) => {
      montarDictado(raiz);
      const cont = $('#filas-tallas', raiz);
      const contar = () => { $('#piezas', raiz).textContent = `${L.piezasTotales(leerTallas(raiz))} pzs`; };
      const poner = (lista) => { cont.innerHTML = (lista.length ? lista : [{ talla: '', piezas: '' }]).map(filaTalla).join(''); contar(); };
      const grupos = (req) => {
        const gs = req ? L.gruposPorCantidad(req.tallas) : [];
        const el = $('#grupos', raiz);
        el.innerHTML = req && gs.length > 1 ? `<small class="chips-nota">Cantidades distintas. Separar:</small>${gs.map((g, i) => `<button type="button" class="chip" data-grupo="${i}">${esc(g.tallas.map((x) => x.talla).join(' '))} · ${g.piezas} pzs</button>`).join('')}<button type="button" class="chip" data-grupo="todas">Todas</button>` : '';
        el.onclick = (e) => { const b = e.target.closest('[data-grupo]'); if (!b) return; poner((b.dataset.grupo === 'todas' ? req.tallas : gs[Number(b.dataset.grupo)].tallas).map((x) => ({ ...x }))); };
      };
      if (!edicion) grupos(inicial);
      raiz.addEventListener('click', (e) => {
        const b = e.target.closest('[data-req]'); if (!b) return;
        const r = reqs[Number(b.dataset.req)];
        $('#material', raiz).value = r.material; $('#telaNombre', raiz).value = r.nombre; $('#color', raiz).value = r.color; $('#tono', raiz).value = r.tono;
        $$('[data-req]', raiz).forEach((x) => x.classList.toggle('activo', x === b));
        poner(r.tallas.map((x) => ({ ...x }))); grupos(r);
      });
      $('#b-add-talla', raiz).addEventListener('click', () => { cont.insertAdjacentHTML('beforeend', filaTalla()); cont.lastElementChild.querySelector('input').focus(); });
      cont.addEventListener('click', (e) => { const q = e.target.closest('[data-quitar]'); if (q) { q.closest('[data-fila-talla]').remove(); contar(); } });
      cont.addEventListener('input', contar); contar();
      const calcular = () => {
        const l = L.leerNumero(val(raiz, 'largo')), n = Number(val(raiz, 'tendidos'));
        const ok = l > 0 && n >= 1;
        $('#formula', raiz).textContent = ok ? `${dc(l)} × ${Math.round(n)} ${Math.round(n) === 1 ? 'tendido' : 'tendidos'}` : 'Largo × tendidos';
        $('#resultado', raiz).textContent = ok ? `${dc(L.consumoTrazo({ largoM: l, tendidos: n }))} m` : '0.00 m';
      };
      for (const id of ['largo', 'tendidos']) $(`#${id}`, raiz).addEventListener('input', calcular);
      calcular();
      $('#form-trazo', raiz).addEventListener('submit', async (e) => {
        e.preventDefault();
        await ocupado($('#guardar', raiz), async () => {
          const ancho = L.leerNumero(val(raiz, 'ancho')), largo = L.leerNumero(val(raiz, 'largo')), tend = Number(val(raiz, 'tendidos'));
          const datos = { id: t?.id, pedidoId: p.id, modelo: p.modelo, material: val(raiz, 'material'), telaNombre: val(raiz, 'telaNombre'), color: val(raiz, 'color'), tono: val(raiz, 'tono'), anchoM: ancho, largoM: largo, tendidos: tend, tallas: leerTallas(raiz), observaciones: val(raiz, 'observaciones') };
          const errores = L.validarTrazo(datos);
          if (errores.length) { await aviso('Falta información', errores); return; }
          if (ancho > 3) { if (!(await confirmar('¿Ancho en metros?', [`Escribiste ${ancho} de ancho. Va en metros (por ejemplo 1.42).`], { aceptar: 'Está bien' }))) return; }
          const r = await D.guardarTrazo(datos);
          if (!r.ok) { await aviso('No se pudo guardar', r.error); return; }
          await recargar();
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
// Revisar materiales y comprometer metros
// =====================================================================

ruta('/trazo/:id/reservar', 'pedidos', async ({ id }) => {
  const t = trazoPorId(id); const p = t && pedidoPorId(t.pedidoId);
  if (!t || !p) return sinPedido();
  const consumo = L.consumoTrazo(t);
  const cubierto = L.cubiertoPorReservas(E.reservas, t.id);
  const falta = L.redondear(consumo - cubierto);
  if (falta <= 0) return { titulo: 'Comprometer tela', atras: `#/pedido/${p.id}`, html: `<div class="alerta a-ok">${ico('check')}<div><strong>Trazo completo</strong><span>${dc(cubierto)} m comprometidos.</span></div></div><a class="btn ancho" href="#/pedido/${p.id}" style="margin-top:12px">Volver al pedido</a>` };

  const ev = L.evaluarMateriales({ rollos: E.rollos, mapaTot: E.mapaTot, requisito: { tipo: t.material, nombre: t.telaNombre, color: t.color, tono: t.tono }, anchoTrazoCm: t.anchoM * 100, metrosNecesarios: falta });
  const c = ev.checks;
  const pasos = [
    ['existe', `Existe «${t.telaNombre}»`],
    ['colorTono', `Color y tono${t.color || t.tono ? `: ${[t.color, t.tono].filter(Boolean).join(', ')}` : ' (sin exigencia)'}`],
    ['ancho', `Ancho suficiente (${dc(t.anchoM * 100)} cm)`],
    ['metros', `Metros: ${dc(ev.totalDisponibleCm / 100)} de ${dc(falta)} m`],
  ];
  let fallo = false;
  const lista = pasos.map(([k, txt]) => {
    const cls = fallo ? 'na' : c[k] ? 'si' : 'no';
    if (!fallo && !c[k]) fallo = true;
    return `<li class="${cls}">${ico(cls === 'si' ? 'check' : cls === 'no' ? 'alerta' : 'mas')}<span>${esc(txt)}</span></li>`;
  }).join('');

  const sel = ev.compatibles.map(({ rollo: r, tot }) => `<div class="sel-rollo" data-rollo="${esc(r.codigo)}" data-disp="${tot.disponibleCm}" data-tono="${esc(L.normalizar(r.tono))}" data-color="${esc(L.normalizar(r.color))}" data-txt="${esc([r.color, r.tono].filter(Boolean).join(', ') || 'sin color')}">
      <input type="checkbox" aria-label="Usar el rollo ${esc(r.codigo)}">
      <div><div class="item-titulo"><b>${esc(r.codigo)} · ${esc([r.color, r.tono].filter(Boolean).join(', ') || r.nombre)}</b></div>
      <div class="sub">${ico('pin')} ${esc(r.ubicacion || 'Sin ubicación')} · ${r.anchoCm} cm</div><div class="sub">Disponible <b>${dc(tot.disponible)} m</b></div></div>
      <div class="asig"><input type="text" inputmode="decimal" placeholder="Metros" aria-label="Metros del rollo ${esc(r.codigo)}" disabled><span class="sub">m</span></div></div>`).join('');

  const html = `
    <div class="panel pila-chica"><div class="folio-linea"><span class="folio">${esc(p.folio)}</span><span>${esc(p.modelo || p.patron)}</span></div>
      <div class="gran-cifra"><b>${dc(falta)}</b><span>m por comprometer · ${esc([t.telaNombre, t.color, t.tono].filter(Boolean).join(' '))}${cubierto > 0 ? ` · ya ${dc(cubierto)} de ${dc(consumo)}` : ''}</span></div></div>
    <div class="seccion"><ul class="pasos">${lista}</ul>
      ${ev.mensajes.map((x) => `<div class="alerta a-${/^Aviso|Ningún/.test(x) ? 'aviso' : 'peligro'}" style="margin-top:8px">${ico('alerta')}<div><span style="color:var(--tinta)">${esc(x)}</span></div></div>`).join('')}</div>
    ${ev.compatibles.length ? `<div class="seccion"><h2>Rollos</h2><div class="pila-chica" id="sel-rollos">${sel}</div>
      <div class="panel seccion" id="resumen-asig" aria-live="polite"></div><div id="aviso-mezcla"></div>
      <button class="btn ancho" id="b-reservar" style="margin-top:12px" disabled>Comprometer metros</button></div>` : `<div class="seccion"><button class="btn sec ancho" id="b-detener">Marcar «Pendiente de material»</button></div>`}
    ${ev.descartados.length ? `<details class="seccion"><summary class="resumen">No sirven (${ev.descartados.length})</summary><div style="margin-top:10px">${ev.descartados.map(({ rollo: r, motivos }) => `<div class="descartado"><b>${esc(r.codigo)} · ${esc([r.color, r.tono].filter(Boolean).join(', ') || r.nombre)}</b><br>${esc(motivos.join('. '))}.</div>`).join('')}</div></details>` : ''}`;

  return {
    titulo: 'Comprometer tela', atras: `#/pedido/${p.id}`, html,
    despues: (raiz) => {
      $('#b-detener', raiz)?.addEventListener('click', (e) => ocupado(e.currentTarget, async () => {
        const r = await D.cambiarEstadoPedido(p.id, 'pendiente_material');
        if (!r.ok) { await aviso('No se pudo cambiar el estado', r.error); return; }
        toast('Pendiente de material'); await recargar(); irA(`#/pedido/${p.id}`);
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
        $('#resumen-asig', raiz).innerHTML = `<div class="gran-cifra"><b style="color:${a > necesarioCm ? 'var(--peligro)' : a === necesarioCm ? 'var(--ok)' : 'var(--tinta)'}">${dc(a / 100)}</b><span>de ${dc(falta)} m${faltaCm > 0 && a > 0 ? ` · faltan ${dc(faltaCm / 100)}` : faltaCm < 0 ? ` · sobran ${dc(-faltaCm / 100)}` : a === necesarioCm ? ' · completo' : ''}</span></div>`;
        const tonos = new Set(marcados.map((f) => `${f.dataset.color}|${f.dataset.tono}`));
        $('#aviso-mezcla', raiz).innerHTML = tonos.size > 1 ? `<div class="alerta a-aviso" style="margin-top:10px">${ico('alerta')}<div><strong>Mezclas tonos o colores distintos</strong><span>${esc(marcados.map((f) => `${f.dataset.rollo}: ${f.dataset.txt}`).join('; '))}</span></div></div>` : '';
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
        const bad = asignaciones.find((x) => Number.isNaN(x.metros) || L.aCm(x.metros) > Number(filas.find((f) => f.dataset.rollo === x.codigo).dataset.disp));
        if (bad) { await aviso('Revisa los metros', `Los metros de ${bad.codigo} no son válidos o superan lo disponible.`); return; }
        const total = asignaciones.reduce((s, x) => s + L.aCm(x.metros), 0);
        const lineas = [`${dc(total / 100)} m: ${asignaciones.map((x) => `${dc(x.metros)} m de ${x.codigo}`).join(', ')}.`, 'Los metros físicos no cambian.'];
        if (total < necesarioCm) lineas.push(`Faltarán ${dc((necesarioCm - total) / 100)} m.`);
        const marcados = filas.filter((f) => f.classList.contains('marcado'));
        if (new Set(marcados.map((f) => `${f.dataset.color}|${f.dataset.tono}`)).size > 1) lineas.push('Estás mezclando tonos o colores distintos.');
        if (!(await confirmar('Comprometer tela', lineas, { aceptar: 'Comprometer' }))) return;
        const r = await correr(() => D.reservarParaTrazo(t.id, asignaciones), { exito: 'Metros comprometidos' });
        if (!r.ok) return;
        await recargar();
        irA(`#/pedido/${p.id}`);
      }));
    },
  };
});

// =====================================================================
// Pantalla «Trazos»
// =====================================================================

ruta('/trazos', 'mas', async () => {
  const conTrazos = L.ordenarPedidos(E.pedidos.filter((p) => trazosDe(p.id).length && p.estado !== 'finalizado'));
  const cerrados = E.pedidos.filter((p) => trazosDe(p.id).length && p.estado === 'finalizado');
  const abiertos = L.ordenarPedidos(E.pedidos.filter((p) => p.estado !== 'finalizado'));
  const tarjeta = (p) => {
    const tz = trazosDe(p.id); const cons = L.consumoPedido(tz);
    return `<div class="panel"><a class="folio-linea" href="#/pedido/${p.id}"><span class="folio">${esc(p.folio)}</span><span>${esc(p.modelo || p.patron)}</span></a><div class="badges" style="margin:6px 0">${badgeEstado(p.estado)}${p.esDemo ? badge('Prueba', 'info') : ''}</div>
      <table class="tabla-simple"><thead><tr><th>Material</th><th>Largo × tend.</th><th>Consumo</th></tr></thead><tbody>${tz.map((t) => `<tr><td>${esc([t.telaNombre, t.color].filter(Boolean).join(' '))}<div class="chico-txt">${esc(L.TIPOS_MATERIAL[t.material])}</div></td><td>${dc(t.largoM)} × ${t.tendidos}</td><td><b>${dc(L.consumoTrazo(t))} m</b></td></tr>`).join('')}
      <tr><td colspan="2"><b>Total</b></td><td><b>${dc(cons.principal + cons.forro + cons.auxiliar)} m</b></td></tr></tbody></table></div>`;
  };
  const html = `
    <div class="panel pila"><h2 class="tit">Calculadora</h2>
      <div class="dos-col">${campo({ id: 'c-largo', etiqueta: 'Largo (m)', tipo: 'decimal' })}${campo({ id: 'c-tend', etiqueta: 'Tendidos', tipo: 'number', extra: 'min="1" inputmode="numeric"' })}</div>
      <div class="resultado-calculo" aria-live="polite"><span class="formula" id="c-formula">Largo × tendidos</span><b id="c-res">0.00 m</b></div></div>
    <div class="seccion"><h2>Nuevo trazo</h2>${abiertos.length ? `<div class="panel pila">${selector({ id: 'sel-ped', etiqueta: 'Pedido', opciones: abiertos.map((p) => [p.id, `${p.folio} · ${p.modelo || p.patron}`]) })}<button class="btn ancho" id="b-nuevo-trazo">${ico('mas2')}Registrar trazo</button></div>` : `<div class="panel vacio"><p>Primero registra un pedido.</p><a class="btn" href="#/pedido/nuevo">Nuevo pedido</a></div>`}</div>
    <div class="seccion"><h2>Trazos por pedido</h2>${conTrazos.length ? `<div class="pila">${conTrazos.map(tarjeta).join('')}</div>` : `<div class="panel vacio"><p>Sin trazos en pedidos abiertos.</p></div>`}</div>
    ${cerrados.length ? `<details class="seccion"><summary class="resumen">Finalizados (${cerrados.length})</summary><div class="pila" style="margin-top:10px">${cerrados.map(tarjeta).join('')}</div></details>` : ''}`;
  return { titulo: 'Trazos', atras: '#/mas', html, despues: (raiz) => {
    const calc = () => {
      const l = L.leerNumero(val(raiz, 'c-largo')), n = Number(val(raiz, 'c-tend'));
      const ok = l > 0 && n >= 1;
      $('#c-formula', raiz).textContent = ok ? `${dc(l)} × ${Math.round(n)}` : 'Largo × tendidos';
      $('#c-res', raiz).textContent = ok ? `${dc(L.consumoTrazo({ largoM: l, tendidos: n }))} m` : '0.00 m';
    };
    $('#c-largo', raiz).addEventListener('input', calc); $('#c-tend', raiz).addEventListener('input', calc);
    $('#b-nuevo-trazo', raiz)?.addEventListener('click', () => irA(`#/trazo/nuevo/${val(raiz, 'sel-ped')}`));
  } };
});
