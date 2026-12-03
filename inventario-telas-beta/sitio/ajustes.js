// ajustes.js — Menú «Más», movimientos, reportes, configuración y respaldos, y estado del proyecto.

import * as L from './logica.js';
import * as D from './db.js';
import { E, recargar, valoresUnicos } from './estado.js';
import {
  $, $$, esc, ico, fecha, fechaHora, m, badge, toast, dialogo, confirmar, aviso, correr, ocupado, campo, selector, val,
} from './ui.js';
import { ruta, irA, refrescar } from './nucleo.js';
import { filaMovimiento, tarjetaRollo } from './inventario.js';
import { crearXlsx, crearCsv, tablasExportables, descargar, sello, puedeCompartirArchivos, compartirArchivo } from './exportar.js';
import { cargarDemo } from './demo.js';
import { baseUrl } from './etiquetas.js';
import { puedeInstalar, yaInstalada, instalar } from './instalar.js';

// =====================================================================
// Menú «Más»
// =====================================================================

ruta('/mas', 'mas', async () => {
  const fila = (href, icono, titulo, sub) => `<a class="item sin-foto" href="${href}" style="grid-template-columns:36px 1fr;align-items:center"><span style="color:var(--indigo)">${ico(icono)}</span><div class="item-cuerpo"><b>${titulo}</b><span class="sub">${sub}</span></div></a>`;
  return {
    titulo: 'Más',
    html: `<div class="lista">
      ${fila('#/registrar', 'mas2', 'Registrar rollo', 'Dar de alta un rollo que acaba de llegar')}
      ${fila('#/trazos', 'pedidos', 'Trazos y consumos', 'Datos de InvesMark y cálculo de metros')}
      ${fila('#/movimientos', 'mover', 'Movimientos', 'Historial de todo lo que ha pasado con la tela')}
      ${fila('#/reportes', 'buscar', 'Reportes', 'Resumen por tela, consumos y revisión del inventario')}
      ${fila('#/etiquetas', 'imprimir', 'Etiquetas QR', 'Imprimir varias etiquetas a la vez')}
      ${fila('#/config', 'bajar', 'Configuración y respaldos', 'Respaldar, restaurar, exportar a Excel, ubicaciones')}
      ${fila('#/acerca', 'check', 'Qué funciona y qué falta', 'Estado de esta versión beta')}
    </div>`,
  };
});

// =====================================================================
// Movimientos
// =====================================================================

const fm = { texto: '', tipo: 'todos', limite: 100 };

function listaMovs() {
  const tokens = L.normalizar(fm.texto).split(' ').filter(Boolean);
  const peds = new Map(E.pedidos.map((p) => [p.id, p.numero]));
  const todos = [...E.movimientos].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || b.id - a.id)
    .filter((x) => fm.tipo === 'todos' || x.tipo === fm.tipo)
    .filter((x) => { const h = L.normalizar([x.rolloId, x.motivo, x.observaciones, peds.get(x.pedidoId), x.ubicacionNueva, x.ubicacionAnterior, L.TIPOS_MOV[x.tipo]].join(' ')); return tokens.every((t) => h.includes(t)); });
  if (!todos.length) return `<div class="panel vacio"><p>No hay movimientos con ese filtro.</p></div>`;
  const ver = todos.slice(0, fm.limite);
  return `<p class="chico-txt" style="margin:0 2px 8px">${todos.length} movimientos</p><div class="panel historial">${ver.map((x) => filaMovimiento(x, { mostrarRollo: true })).join('')}</div>${todos.length > ver.length ? `<button class="btn sec ancho" id="mas-movs" style="margin-top:10px">Ver más</button>` : ''}`;
}

ruta('/movimientos', 'mas', async () => {
  const tipos = [['todos', 'Todos'], ...Object.entries(L.TIPOS_MOV)];
  return {
    titulo: 'Movimientos', atras: '#/mas',
    html: `<div class="buscador"><div class="campo-busca">${ico('buscar')}<input id="buscar" type="search" placeholder="Buscar por rollo, pedido o motivo" value="${esc(fm.texto)}" autocomplete="off"></div>
      <div class="chips" style="margin-top:10px;flex-wrap:nowrap;overflow-x:auto;padding-bottom:4px">${tipos.map(([id, t]) => `<button type="button" class="chip ${fm.tipo === id ? 'activo' : ''}" data-tipo="${id}" style="flex:none">${esc(t)}</button>`).join('')}</div></div><div id="lista-movs">${listaMovs()}</div>`,
    despues: (raiz) => {
      const rep = () => { $('#lista-movs', raiz).innerHTML = listaMovs(); };
      $('#buscar', raiz).addEventListener('input', (e) => { fm.texto = e.target.value; fm.limite = 100; rep(); });
      raiz.addEventListener('click', (e) => {
        const t = e.target.closest('[data-tipo]');
        if (t) { fm.tipo = t.dataset.tipo; fm.limite = 100; $$('[data-tipo]', raiz).forEach((x) => x.classList.toggle('activo', x === t)); rep(); }
        if (e.target.closest('#mas-movs')) { fm.limite += 100; rep(); }
      });
    },
  };
});

// =====================================================================
// Reportes
// =====================================================================

async function bajarExcel() {
  const tablas = tablasExportables(E);
  descargar(`inventario-telas_${sello()}.xlsx`, crearXlsx(tablas.map(({ nombre, columnas, filas }) => ({ nombre, columnas, filas }))));
  toast('Excel descargado');
}

ruta('/reportes', 'mas', async () => {
  const activos = E.rollos.filter((r) => r.estado === 'activo');
  const porTela = new Map();
  for (const r of activos) {
    const k = `${r.tipoMaterial}|${L.normalizar(r.nombre)}`;
    const t = E.mapaTot.get(r.codigo) || { fCm: 0, rCm: 0 };
    const g = porTela.get(k) || { nombre: r.nombre, material: r.tipoMaterial, rollos: 0, f: 0, r: 0 };
    g.rollos += 1; g.f += t.fCm; g.r += t.rCm; porTela.set(k, g);
  }
  const filas = [...porTela.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const problemas = L.verificarIntegridad({ rollos: E.rollos, movimientos: E.movimientos, reservas: E.reservas });
  const pocos = L.resumenInicio({ rollos: E.rollos, mapaTot: E.mapaTot, pedidos: E.pedidos, umbralPocoM: E.config.umbralPocoM }).pocos;
  const conTrazos = E.pedidos.filter((p) => E.trazos.some((t) => t.pedidoId === p.id));
  const consumoRows = conTrazos.map((p) => {
    const tz = E.trazos.filter((t) => t.pedidoId === p.id);
    const est = tz.reduce((s, t) => s + L.aCm(L.consumoTrazo(t)), 0) / 100;
    const rs = E.reservas.filter((r) => r.pedidoId === p.id && r.estado !== 'liberada');
    const res = rs.reduce((s, r) => s + L.aCm(r.metros), 0) / 100;
    const real = rs.filter((r) => r.estado === 'consumida').reduce((s, r) => s + L.aCm(r.metrosReales), 0) / 100;
    return { p, est, res, real, cerrado: rs.length > 0 && rs.every((r) => r.estado === 'consumida') };
  });
  const tablas = tablasExportables(E);

  const html = `
    <div class="seccion" style="margin-top:0"><h2>Revisión del inventario</h2>${problemas.length ? problemas.map((x) => `<div class="alerta a-${x.nivel === 'error' ? 'peligro' : 'aviso'}">${ico('alerta')}<div><strong>${x.nivel === 'error' ? 'Error' : 'Aviso'}</strong><span style="color:var(--tinta)">${esc(x.mensaje)}</span></div></div>`).join('') : `<div class="alerta a-ok">${ico('check')}<div><strong>Todo coherente</strong><span>El historial y las reservas cuentan la misma historia en los ${E.rollos.length} rollos.</span></div></div>`}
      <p class="chico-txt" style="margin-top:8px">Se comprueba que físico, reservado y disponible salgan del historial, y que cada reserva descuente una sola vez.</p></div>
    <div class="seccion"><h2>Metros por tela</h2>${filas.length ? `<div class="panel" style="padding:8px 12px"><table class="tabla-simple"><thead><tr><th>Tela</th><th>Rollos</th><th>Físico</th><th>Disp.</th></tr></thead><tbody>${filas.map((g) => `<tr><td>${esc(g.nombre)}<div class="chico-txt">${esc(L.TIPOS_MATERIAL[g.material] || '')}${g.r ? `, reservado ${L.formatoM(g.r / 100)} m` : ''}</div></td><td>${g.rollos}</td><td>${L.formatoM(g.f / 100)}</td><td><b>${L.formatoM((g.f - g.r) / 100)}</b></td></tr>`).join('')}</tbody></table></div>` : '<div class="panel vacio"><p>Sin rollos activos.</p></div>'}</div>
    <div class="seccion"><h2>Consumo por pedido</h2>${consumoRows.length ? `<div class="panel" style="padding:8px 12px"><table class="tabla-simple"><thead><tr><th>Pedido</th><th>Estimado</th><th>Reservado</th><th>Real</th></tr></thead><tbody>${consumoRows.map((x) => `<tr><td><a href="#/pedido/${x.p.id}">${esc(x.p.numero)}</a></td><td>${L.formatoM(x.est)}</td><td>${L.formatoM(x.res)}</td><td>${x.real ? `<b>${L.formatoM(x.real)}</b>` : '—'}</td></tr>`).join('')}</tbody></table></div><p class="chico-txt" style="margin-top:6px">Metros. «Real» es lo que registraste al cerrar el consumo.</p>` : '<div class="panel vacio"><p>Aún no hay trazos.</p></div>'}</div>
    <div class="seccion"><h2>Poca tela (${L.formatoM(E.config.umbralPocoM)} m o menos)</h2>${pocos.length ? `<div class="lista">${pocos.map((x) => tarjetaRollo(x.rollo)).join('')}</div>` : '<div class="panel vacio"><p>Ningún rollo con poca tela.</p></div>'}</div>
    <div class="seccion"><h2>Descargar tablas</h2><div class="panel pila">
      <button class="btn ancho" id="b-xlsx">${ico('bajar')}Excel con todas las tablas</button>
      <div class="chips">${tablas.map((t) => `<button type="button" class="chip" data-csv="${t.id}">CSV de ${esc(t.nombre.toLowerCase())}</button>`).join('')}</div></div></div>`;
  return { titulo: 'Reportes', atras: '#/mas', html, despues: (raiz) => {
    $('#b-xlsx', raiz).addEventListener('click', (e) => ocupado(e.currentTarget, bajarExcel));
    raiz.addEventListener('click', (e) => {
      const b = e.target.closest('[data-csv]'); if (!b) return;
      const t = tablas.find((x) => x.id === b.dataset.csv);
      descargar(`${t.id}_${sello()}.csv`, crearCsv(t.columnas, t.filas)); toast('CSV descargado');
    });
  } };
});

// =====================================================================
// Configuración y respaldos
// =====================================================================

function diasTxt(iso) {
  if (!iso) return 'Nunca';
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return `${fechaHora(iso)} (${d === 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`})`;
}

async function crearRespaldo({ conFotos, compartir }) {
  const respaldo = await D.exportarRespaldo({ conFotos });
  const blob = new Blob([JSON.stringify(respaldo)], { type: 'application/json' });
  const nombre = `respaldo-telas_${sello()}${conFotos ? '' : '_sin-fotos'}.json`;
  if (compartir) {
    try { await compartirArchivo(nombre, blob, 'Respaldo del inventario de telas'); } catch (e) { if (e?.name === 'AbortError') return false; throw e; }
  } else descargar(nombre, blob);
  await D.marcarRespaldoHecho();
  await refrescar();
  toast(compartir ? 'Respaldo enviado' : `Respaldo descargado: ${nombre}`);
  return true;
}

async function restaurar(archivo) {
  let obj;
  try { obj = JSON.parse(await archivo.text()); } catch { await aviso('Archivo no válido', 'Ese archivo no se puede leer. Elige un respaldo .json creado por esta aplicación.'); return; }
  const v = L.validarRespaldo(obj);
  if (!v.ok) { await aviso('No se puede restaurar', v.errores); return; }
  const c = v.conteos;
  const hayDatos = E.rollos.length || E.pedidos.length;
  const errores = v.integridad.filter((x) => x.nivel === 'error');
  const html = `<p>Respaldo creado el <b>${fechaHora(obj.fecha)}</b> (versión ${esc(obj.version || '?')}).</p>
    <p>Contiene <b>${c.rollos}</b> rollos, <b>${c.movimientos}</b> movimientos, <b>${c.pedidos}</b> pedidos, <b>${c.trazos}</b> trazos y <b>${c.fotos}</b> fotos.</p>
    ${errores.length ? `<div class="alerta a-peligro">${ico('alerta')}<div><strong>Este respaldo tiene ${errores.length} inconsistencia(s)</strong><span style="color:var(--tinta)">${esc(errores[0].mensaje)}</span></div></div>` : ''}
    ${hayDatos ? `<div class="alerta a-aviso">${ico('alerta')}<div><strong>Se reemplazarán todos los datos actuales</strong><span style="color:var(--tinta)">Ahora hay ${E.rollos.length} rollos y ${E.pedidos.length} pedidos en este teléfono.</span></div></div>
    <label class="fila" style="gap:12px"><input type="checkbox" id="resp-previo" checked><span>Descargar antes un respaldo de los datos actuales</span></label>` : ''}`;
  const ok = await dialogo({ titulo: 'Restaurar respaldo', html, aceptar: 'Restaurar', peligro: !!hayDatos, leer: (el) => ({ ok: true, valor: { previo: !!$('#resp-previo', el)?.checked } }) });
  if (!ok) return;
  if (ok.previo) await crearRespaldo({ conFotos: true, compartir: false });
  const r = await D.restaurarRespaldo(obj);
  if (!r.ok) { await aviso('No se pudo restaurar', r.error + ' Tus datos anteriores siguen intactos.'); return; }
  await recargar();
  toast('Respaldo restaurado'); irA('#/');
}

ruta('/config', 'mas', async () => {
  const alm = await D.estadoAlmacenamiento();
  const cfg = E.config;
  const tablas = tablasExportables(E);
  const demos = E.rollos.filter((r) => r.esDemo).length;
  const mb = (n) => (n == null ? '—' : `${(n / 1048576).toFixed(1)} MB`);
  const html = `
    <div class="panel pila"><h2 style="font-size:18px">Respaldo</h2>
      <p class="sub">Último respaldo: <b>${esc(diasTxt(E.ultimoRespaldo))}</b></p>
      <button class="btn ancho" id="b-resp">${ico('bajar')}Crear respaldo completo (con fotos)</button>
      ${puedeCompartirArchivos() ? `<button class="btn cinta ancho" id="b-resp-comp">Enviar respaldo a Drive, WhatsApp o correo</button>` : ''}
      <button class="btn sec ancho" id="b-resp-ligero">Respaldo ligero (sin fotos)</button>
      <p class="chico-txt">El respaldo es un archivo .json con todo. <b>Guárdalo fuera del teléfono</b> (Google Drive, correo, WhatsApp a ti misma): si el teléfono se pierde o se borran los datos del navegador, ese archivo es tu salvación.</p></div>
    <div class="panel pila seccion"><h2 style="font-size:18px">Restaurar un respaldo</h2>
      <p class="sub">Reemplaza todos los datos de este teléfono por los del archivo. Antes de hacerlo te ofrece guardar los datos actuales.</p>
      <label class="btn sec ancho" for="arch-resp" style="cursor:pointer">Elegir archivo de respaldo…</label><input type="file" id="arch-resp" accept=".json,application/json" hidden></div>
    <div class="panel pila seccion"><h2 style="font-size:18px">Exportar a Excel o CSV</h2>
      <button class="btn ancho" id="b-xlsx">${ico('bajar')}Excel con todas las tablas</button>
      <div class="chips">${tablas.map((t) => `<button type="button" class="chip" data-csv="${t.id}">CSV de ${esc(t.nombre.toLowerCase())}</button>`).join('')}</div>
      <p class="chico-txt">Sirve para consultar o imprimir. Para recuperar datos usa el respaldo .json, no el Excel.</p></div>
    <div class="panel pila seccion"><h2 style="font-size:18px">Ubicaciones</h2>
      <div class="pila-chica">${E.ubicaciones.length ? [...E.ubicaciones].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true })).map((u) => {
        const n = E.rollos.filter((r) => r.estado === 'activo' && L.normalizar(r.ubicacion) === L.normalizar(u.nombre)).length;
        return `<div class="fila" style="justify-content:space-between;opacity:${u.activa === false ? '.55' : '1'}"><div><b>${esc(u.nombre)}</b><div class="chico-txt">${n} ${n === 1 ? 'rollo' : 'rollos'}${u.activa === false ? ', oculta en las listas' : ''}</div></div><button class="btn sec chico" data-ubic="${esc(u.nombre)}" data-activa="${u.activa === false}">${u.activa === false ? 'Mostrar' : 'Ocultar'}</button></div>`;
      }).join('') : '<p class="sub">Todavía no hay ubicaciones. Se crean al registrar rollos o aquí abajo.</p>'}</div>
      <div class="con-unidad" style="grid-template-columns:1fr auto">${campo({ id: 'nueva-ubic', etiqueta: 'Agregar ubicación', extra: 'placeholder="Rack C, nivel 1"' })}<button class="btn" id="b-ubic">Agregar</button></div></div>
    <div class="panel seccion"><h2 style="font-size:18px;margin-bottom:12px">Preferencias</h2><form class="formulario" id="form-pref" novalidate>
      <div class="dos-col">${campo({ id: 'umbral', etiqueta: 'Poca tela (m o menos)', tipo: 'decimal', valor: String(cfg.umbralPocoM) })}${campo({ id: 'dias', etiqueta: 'Avisar pedidos (días antes)', tipo: 'number', valor: cfg.diasAlerta, extra: 'min="0" inputmode="numeric"' })}</div>
      <div class="dos-col">${campo({ id: 'prefijo', etiqueta: 'Prefijo de códigos', valor: cfg.prefijo, ayuda: 'Solo afecta rollos nuevos.' })}${campo({ id: 'recibe', etiqueta: 'Quién recibe (por defecto)', valor: cfg.recibioPorDefecto })}</div>
      ${campo({ id: 'url', etiqueta: 'Dirección que va dentro del QR', valor: cfg.urlBase, extra: `placeholder="${esc(baseUrl({}))}"`, ayuda: 'Déjala vacía: se usa la dirección actual de la app. Las etiquetas ya impresas no cambian si la modificas; el escáner de esta app lee el código aunque la dirección sea otra.' })}
      <button class="btn ancho" type="submit">Guardar preferencias</button></form></div>
    <div class="panel pila seccion"><h2 style="font-size:18px">Instalar en el teléfono</h2>
      ${yaInstalada() ? `<div class="alerta a-ok">${ico('check')}<div><strong>La app ya está instalada</strong></div></div>` : puedeInstalar() ? `<button class="btn ancho" id="b-instalar">Agregar a la pantalla de inicio</button>` : `<p class="sub">En Chrome toca los tres puntos (⋮) y elige <b>Instalar aplicación</b> o <b>Agregar a la pantalla de inicio</b>.</p>`}</div>
    <div class="panel pila seccion"><h2 style="font-size:18px">Dónde están tus datos</h2>
      <p class="sub">En la memoria de Chrome de <b>este teléfono</b> (IndexedDB), ligada a la dirección de la app. No se envían a ningún servidor.</p>
      <div class="datos"><div class="dato"><dt>Almacenamiento protegido</dt><dd>${alm.persistente === null ? 'No se puede saber' : alm.persistente ? 'Sí' : 'No'}</dd></div><div class="dato"><dt>Espacio usado</dt><dd>${mb(alm.usado)}</dd></div></div>
      ${alm.persistente === false ? `<button class="btn sec ancho" id="b-persist">Pedir que Chrome no borre los datos</button>` : ''}
      <p class="chico-txt">Chrome puede borrar los datos de un sitio si el teléfono se queda sin espacio, si limpias «datos de sitios» o si desinstalas Chrome. Por eso los respaldos son obligatorios.</p></div>
    <div class="panel pila seccion"><h2 style="font-size:18px">Datos de prueba</h2>
      <p class="sub">Rollos y pedidos <b>ficticios</b> (códigos DEMO) para probar la aplicación. Se marcan con «Prueba» y se borran sin tocar tus datos reales.</p>
      <button class="btn sec ancho" id="b-demo">Cargar datos de prueba</button>${demos ? `<button class="btn peligro-suave ancho" id="b-demo-borrar">Borrar los datos de prueba</button>` : ''}</div>
    <div class="panel pila seccion"><h2 style="font-size:18px;color:var(--peligro)">Zona de peligro</h2>
      <p class="sub">Borra todo lo guardado en este teléfono: rollos, movimientos, pedidos, fotos. Haz un respaldo antes.</p>
      <button class="btn peligro-suave ancho" id="b-todo">Borrar todos los datos…</button></div>
    <p class="chico-txt" style="text-align:center;margin-top:16px">Versión ${esc(D.APP_VERSION)}. <a href="#/acerca">Qué funciona y qué falta</a></p>`;

  return { titulo: 'Configuración y respaldos', atras: '#/mas', html, despues: (raiz) => {
    $('#b-resp', raiz).addEventListener('click', (e) => ocupado(e.currentTarget, () => crearRespaldo({ conFotos: true, compartir: false })));
    $('#b-resp-comp', raiz)?.addEventListener('click', (e) => ocupado(e.currentTarget, () => crearRespaldo({ conFotos: true, compartir: true })));
    $('#b-resp-ligero', raiz).addEventListener('click', (e) => ocupado(e.currentTarget, () => crearRespaldo({ conFotos: false, compartir: false })));
    $('#arch-resp', raiz).addEventListener('change', async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await restaurar(f); });
    $('#b-xlsx', raiz).addEventListener('click', (e) => ocupado(e.currentTarget, bajarExcel));
    raiz.addEventListener('click', async (e) => {
      const c = e.target.closest('[data-csv]');
      if (c) { const t = tablas.find((x) => x.id === c.dataset.csv); descargar(`${t.id}_${sello()}.csv`, crearCsv(t.columnas, t.filas)); toast('CSV descargado'); return; }
      const u = e.target.closest('[data-ubic]');
      if (u) { await D.ocultarUbicacion(u.dataset.ubic, u.dataset.activa === 'true'); await refrescar(); }
    });
    $('#b-ubic', raiz).addEventListener('click', (e) => ocupado(e.currentTarget, async () => {
      const r = await D.agregarUbicacion(val(raiz, 'nueva-ubic'));
      if (!r.ok) { await aviso('No se pudo agregar', r.error); return; }
      toast(`Ubicación «${r.nombre}» agregada`); await refrescar();
    }));
    $('#form-pref', raiz).addEventListener('submit', async (e) => {
      e.preventDefault();
      const umbral = L.leerNumero(val(raiz, 'umbral')), dias = Number(val(raiz, 'dias'));
      if (Number.isNaN(umbral) || umbral < 0 || !(dias >= 0)) { await aviso('Revisa los datos', 'Escribe números válidos en «Poca tela» y en los días de aviso.'); return; }
      await D.guardarConfig({ umbralPocoM: umbral, diasAlerta: Math.round(dias), prefijo: val(raiz, 'prefijo') || 'ROL', recibioPorDefecto: val(raiz, 'recibe'), urlBase: val(raiz, 'url') });
      toast('Preferencias guardadas'); await refrescar();
    });
    $('#b-instalar', raiz)?.addEventListener('click', async () => { await instalar(); await refrescar(); });
    $('#b-persist', raiz)?.addEventListener('click', async () => { const ok = await D.pedirPersistencia(); toast(ok ? 'Chrome protegerá los datos' : 'Chrome no lo concedió (suele hacerlo al instalar la app)', ok ? 'ok' : 'aviso'); await refrescar(); });
    $('#b-demo', raiz).addEventListener('click', (e) => ocupado(e.currentTarget, async () => {
      if (!(await confirmar('Cargar datos de prueba', ['Se agregarán 5 rollos (DEMO-001 a DEMO-005) y 3 pedidos ficticios. No se tocan tus datos reales.'], { aceptar: 'Cargar' }))) return;
      const r = await cargarDemo();
      if (!r.ok) { await aviso('No se pudo cargar', r.error); return; }
      toast('Datos de prueba cargados'); await refrescar();
    }));
    $('#b-demo-borrar', raiz)?.addEventListener('click', (e) => ocupado(e.currentTarget, async () => {
      if (!(await confirmar('Borrar datos de prueba', ['Se borrarán solo los rollos, movimientos, reservas, trazos y pedidos marcados como «Prueba».'], { aceptar: 'Borrar datos de prueba', peligro: true }))) return;
      const r = await D.borrarDatosDemo();
      if (!r.ok) { await aviso('No se borró nada', r.error); return; }
      toast('Datos de prueba borrados'); await refrescar();
    }));
    $('#b-todo', raiz).addEventListener('click', (e) => ocupado(e.currentTarget, async () => {
      const r = await dialogo({
        titulo: 'Borrar todos los datos', peligro: true, aceptar: 'Borrar todo',
        html: `<p>Se borrarán <b>${E.rollos.length}</b> rollos, <b>${E.movimientos.length}</b> movimientos y <b>${E.pedidos.length}</b> pedidos de este teléfono. No se puede deshacer.</p><p>Para confirmar, escribe <b>BORRAR</b>.</p>${campo({ id: 'conf', etiqueta: 'Confirmación' })}`,
        leer: (el) => (val(el, 'conf').toUpperCase() === 'BORRAR' ? { ok: true, valor: true } : { ok: false, error: 'Escribe la palabra BORRAR para continuar.' }),
      });
      if (!r) return;
      await D.borrarTodo(); await recargar(); toast('Datos borrados'); irA('#/');
    }));
  } };
});

// =====================================================================
// Qué funciona y qué falta
// =====================================================================

const LISTO = [
  'Registro individual de rollos con código único, fotos de tela y etiqueta, y todos los datos pedidos',
  'Edición de rollos (los metros iniciales solo se corrigen si no hay movimientos; después, con «Ajustar inventario»)',
  'Metros físicos, reservados y disponibles calculados siempre desde el historial (nunca se escriben a mano)',
  'Ubicaciones editables, con historial de cambios, y búsqueda por nombre, color, tono, proveedor, código y lugar',
  'Vista por tela y por ubicación',
  'Código QR único por rollo, etiquetas en 4 tamaños (impresión y PNG) y escáner con la cámara',
  'Movimientos: entrada, ubicación, reserva, liberación, consumo, devolución, ajuste, baja y entrega a corte',
  'Pedidos con estados, prioridad, aprobaciones y orden por fecha o prioridad',
  'Trazos con cálculo automático (largo × tendidos), varios por pedido, suma por material y calculadora rápida',
  'Validación de tela, color, tono, ancho y metros antes de reservar; elección de uno o varios rollos',
  'Reservas, entrega a corte y consumo real con liberación del sobrante, sin descontar dos veces',
  'Panel de inicio con alertas, respaldo/restauración en .json, Excel y CSV, datos de prueba marcados como ficticios',
  'Funciona sin internet una vez abierta la primera vez; se instala como app desde Chrome',
];
const PENDIENTE = [
  'Lectura de etiquetas con inteligencia artificial (requiere un servicio externo; la captura manual funciona)',
  'Interpretar órdenes de producción y extraer datos de fotos con IA',
  'Varios usuarios e inicio de sesión (la beta es para una sola usuaria)',
  'Sincronización en la nube entre teléfonos (opcional; hoy los datos viven en este teléfono y se mueven con respaldos)',
  'Respaldo automático programado (hoy es manual, con recordatorio en Inicio)',
  'Dictado por voz sin internet: el dictado de Chrome necesita conexión; el teclado de Android también sirve',
  'Imprimir directo a una impresora de etiquetas Bluetooth desde la app (se imprime desde el diálogo del teléfono o se descarga el PNG)',
];

ruta('/acerca', 'mas', async () => ({
  titulo: 'Qué funciona y qué falta', atras: '#/mas',
  html: `<div class="pila"><div class="panel"><h2 style="font-size:18px;margin-bottom:10px">Terminado en esta beta</h2><ul class="lista-aviso">${LISTO.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
    <div class="panel"><h2 style="font-size:18px;margin-bottom:10px">Pendiente (no está en la app)</h2><ul class="lista-aviso">${PENDIENTE.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
    <p class="chico-txt" style="text-align:center">Versión ${esc(D.APP_VERSION)}</p></div>`,
}));
