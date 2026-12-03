// db.js — Almacenamiento permanente (IndexedDB) y operaciones atómicas.
//
// Dónde viven los datos: en IndexedDB del navegador Chrome de este teléfono, ligado a la dirección (URL) de la app.
// Reglas de seguridad de esta capa:
//   * Toda operación que mueve metros ocurre dentro de UNA transacción y vuelve a leer el estado dentro de ella.
//     Si dos toques llegan casi a la vez, el segundo ve el resultado del primero y se rechaza.
//   * Los movimientos nunca se editan ni se borran (solo los datos de prueba, con su botón propio).
//   * Las migraciones de versión solo AGREGAN almacenes; jamás borran datos.

import * as L from './logica.js';

const NOMBRE_DB = 'inventario-textil';
const VERSION_DB = 1;
export const APP_VERSION = '0.1.0-beta';

const CONFIG_BASE = { umbralPocoM: 5, diasAlerta: 3, prefijo: 'ROL', recibioPorDefecto: '', urlBase: '' };

let _db = null;

export function abrirDB() {
  if (_db) return Promise.resolve(_db);
  return new Promise((resolve, reject) => {
    const rq = indexedDB.open(NOMBRE_DB, VERSION_DB);
    rq.onupgradeneeded = (ev) => migrar(rq.result, ev.oldVersion);
    rq.onsuccess = () => {
      _db = rq.result;
      _db.onversionchange = () => { _db.close(); _db = null; };
      resolve(_db);
    };
    rq.onerror = () => reject(rq.error || new Error('No se pudo abrir la base de datos.'));
    rq.onblocked = () => reject(new Error('Hay otra pestaña de la app abierta con una versión anterior. Ciérrala y vuelve a intentar.'));
  });
}

function migrar(db, desde) {
  // REGLA: nunca borrar almacenes ni datos aquí; solo agregar. Cada versión nueva agrega su bloque "if (desde < N)".
  if (desde < 1) {
    db.createObjectStore('meta', { keyPath: 'clave' });
    db.createObjectStore('rollos', { keyPath: 'codigo' });
    const mv = db.createObjectStore('movimientos', { keyPath: 'id', autoIncrement: true });
    mv.createIndex('rolloId', 'rolloId');
    mv.createIndex('reservaId', 'reservaId');
    mv.createIndex('pedidoId', 'pedidoId');
    const rs = db.createObjectStore('reservas', { keyPath: 'id', autoIncrement: true });
    rs.createIndex('rolloId', 'rolloId');
    rs.createIndex('pedidoId', 'pedidoId');
    rs.createIndex('trazoId', 'trazoId');
    db.createObjectStore('pedidos', { keyPath: 'id', autoIncrement: true });
    const tz = db.createObjectStore('trazos', { keyPath: 'id', autoIncrement: true });
    tz.createIndex('pedidoId', 'pedidoId');
    db.createObjectStore('fotos', { keyPath: 'id', autoIncrement: true });
    db.createObjectStore('ubicaciones', { keyPath: 'nombre' });
  }
}

const pedir = (rq) => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
const ahora = () => new Date().toISOString();
const falla = (error) => ({ ok: false, error });

/** Ejecuta fn dentro de una transacción. Si fn lanza un error, TODO se deshace. */
export async function transaccion(almacenes, modo, fn) {
  const db = await abrirDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(almacenes, modo);
    let resultado, fallo = null;
    tx.oncomplete = () => resolve(resultado);
    tx.onabort = () => reject(fallo || tx.error || new Error('La operación se canceló y no se guardó ningún cambio.'));
    (async () => {
      try { resultado = await fn(tx); } catch (e) { fallo = e; try { tx.abort(); } catch { /* ya cerrada */ } }
    })();
  });
}

const sinId = (o) => { const c = { ...o }; if (c.id === undefined || c.id === null) delete c.id; return c; };

// ---------- Lectura general ----------

export async function cargarTodo() {
  const db = await abrirDB();
  const tx = db.transaction(['rollos', 'movimientos', 'reservas', 'pedidos', 'trazos', 'ubicaciones', 'meta'], 'readonly');
  const g = (n) => pedir(tx.objectStore(n).getAll());
  const [rollos, movimientos, reservas, pedidos, trazos, ubicaciones, meta] = await Promise.all(
    ['rollos', 'movimientos', 'reservas', 'pedidos', 'trazos', 'ubicaciones', 'meta'].map(g));
  const m = Object.fromEntries(meta.map((x) => [x.clave, x.valor]));
  return {
    rollos, movimientos, reservas, pedidos, trazos, ubicaciones,
    config: { ...CONFIG_BASE, ...(m.config || {}) },
    ultimoRespaldo: m.ultimoRespaldo || null,
    mapaTot: L.indexarTotales(movimientos),
  };
}

export async function guardarConfig(cambios) {
  return transaccion(['meta'], 'readwrite', async (tx) => {
    const s = tx.objectStore('meta');
    const act = (await pedir(s.get('config')))?.valor || {};
    await pedir(s.put({ clave: 'config', valor: { ...CONFIG_BASE, ...act, ...cambios } }));
    return { ok: true };
  });
}

// ---------- Fotos ----------

const _urls = new Map();
export async function urlFoto(id) {
  if (!id) return null;
  if (_urls.has(id)) return _urls.get(id);
  const db = await abrirDB();
  const rec = await pedir(db.transaction('fotos').objectStore('fotos').get(id));
  if (!rec) return null;
  const u = URL.createObjectURL(rec.blob);
  _urls.set(id, u);
  return u;
}
export function olvidarUrlFoto(id) { const u = _urls.get(id); if (u) { URL.revokeObjectURL(u); _urls.delete(id); } }

// ---------- Ubicaciones ----------

export async function agregarUbicacion(nombre) {
  const n = String(nombre || '').trim();
  if (!n) return falla('Escribe el nombre de la ubicación.');
  return transaccion(['ubicaciones'], 'readwrite', async (tx) => {
    const s = tx.objectStore('ubicaciones');
    const todas = await pedir(s.getAll());
    const ya = todas.find((u) => L.normalizar(u.nombre) === L.normalizar(n));
    if (ya) {
      if (ya.activa === false) await pedir(s.put({ ...ya, activa: true }));
      return { ok: true, nombre: ya.nombre };
    }
    await pedir(s.put({ nombre: n, activa: true }));
    return { ok: true, nombre: n };
  });
}
export async function ocultarUbicacion(nombre, activa) {
  return transaccion(['ubicaciones'], 'readwrite', async (tx) => {
    const s = tx.objectStore('ubicaciones');
    const u = await pedir(s.get(nombre));
    if (u) await pedir(s.put({ ...u, activa }));
    return { ok: true };
  });
}

// ---------- Rollos ----------

const CAMPOS_TEXTO = ['tipoMaterial', 'nombre', 'tipoTela', 'proveedor', 'fechaRecepcion', 'recibio', 'color', 'tono', 'estampado', 'colorFondo', 'observaciones'];

function validarDatosRollo(d) {
  if (!String(d.nombre || '').trim()) return 'Escribe el nombre de la tela.';
  if (!(Number(d.metrosIniciales) > 0)) return 'Los metros iniciales deben ser mayores que cero.';
  if (!(Number(d.anchoCm) > 0)) return 'Escribe el ancho de la tela.';
  return null;
}

/** Crea un rollo con su movimiento de entrada. opciones.codigo/esDemo solo se usan para datos de prueba. */
export async function crearRollo(datos, blobs = {}, opciones = {}) {
  const e = validarDatosRollo(datos);
  if (e) return falla(e);
  return transaccion(['meta', 'rollos', 'movimientos', 'fotos', 'ubicaciones'], 'readwrite', async (tx) => {
    const meta = tx.objectStore('meta');
    const rolls = tx.objectStore('rollos');
    let codigo = opciones.codigo;
    if (!codigo) {
      const cfg = (await pedir(meta.get('config')))?.valor || {};
      const prefijo = String(cfg.prefijo || CONFIG_BASE.prefijo).trim() || CONFIG_BASE.prefijo;
      let n = (await pedir(meta.get('contadorRollo')))?.valor || 0;
      do { n += 1; codigo = `${prefijo}-${String(n).padStart(4, '0')}`; } while (await pedir(rolls.get(codigo)));
      await pedir(meta.put({ clave: 'contadorRollo', valor: n }));
    } else if (await pedir(rolls.get(codigo))) {
      return falla(`Ya existe un rollo con el código ${codigo}.`);
    }
    const fotos = tx.objectStore('fotos');
    const fotoTelaId = blobs.fotoTela ? await pedir(fotos.add({ blob: blobs.fotoTela, tipo: 'tela', fecha: ahora() })) : null;
    const fotoEtiquetaId = blobs.fotoEtiqueta ? await pedir(fotos.add({ blob: blobs.fotoEtiqueta, tipo: 'etiqueta', fecha: ahora() })) : null;

    const rollo = { codigo, estado: 'activo', creado: ahora(), actualizado: ahora(), esDemo: !!opciones.esDemo, fotoTelaId, fotoEtiquetaId };
    for (const k of CAMPOS_TEXTO) rollo[k] = String(datos[k] ?? '').trim();
    rollo.tipoMaterial = rollo.tipoMaterial || 'principal';
    rollo.fechaRecepcion = rollo.fechaRecepcion || L.hoyISO();
    rollo.anchoCm = L.redondear(datos.anchoCm);
    rollo.metrosIniciales = L.redondear(datos.metrosIniciales);
    rollo.ubicacion = String(datos.ubicacion ?? '').trim();

    const plan = L.planEntrada(rollo, { fecha: opciones.fecha });
    if (!plan.ok) return plan;
    await pedir(rolls.add(rollo));
    for (const m of plan.movimientos) await pedir(tx.objectStore('movimientos').add(m));
    if (rollo.ubicacion) {
      const us = tx.objectStore('ubicaciones');
      const todas = await pedir(us.getAll());
      if (!todas.some((u) => L.normalizar(u.nombre) === L.normalizar(rollo.ubicacion))) await pedir(us.put({ nombre: rollo.ubicacion, activa: true }));
    }
    return { ok: true, codigo };
  });
}

export async function editarRollo(codigo, cambios, blobs = {}) {
  return transaccion(['rollos', 'movimientos', 'fotos'], 'readwrite', async (tx) => {
    const rolls = tx.objectStore('rollos');
    const r = await pedir(rolls.get(codigo));
    if (!r) return falla('El rollo no existe.');
    const movs = await pedir(tx.objectStore('movimientos').index('rolloId').getAll(codigo));
    const nuevo = { ...r };
    for (const k of CAMPOS_TEXTO) if (k in cambios) nuevo[k] = String(cambios[k] ?? '').trim();
    if ('anchoCm' in cambios) nuevo.anchoCm = L.redondear(cambios.anchoCm);
    const e = validarDatosRollo({ ...nuevo, metrosIniciales: cambios.metrosIniciales ?? r.metrosIniciales });
    if (e) return falla(e);

    if ('metrosIniciales' in cambios && L.aCm(cambios.metrosIniciales) !== L.aCm(r.metrosIniciales)) {
      const soloEntrada = movs.length === 1 && movs[0].tipo === 'entrada';
      if (!soloEntrada) return falla('Este rollo ya tiene movimientos, por eso sus metros iniciales no se pueden cambiar aquí. Usa «Ajustar inventario» para corregir los metros.');
      const m = L.redondear(cambios.metrosIniciales);
      const nota = `Metros iniciales corregidos de ${L.formatoM(r.metrosIniciales)} a ${L.formatoM(m)} (${L.hoyISO()}).`;
      await pedir(tx.objectStore('movimientos').put({ ...movs[0], metros: m, deltaFisico: m, observaciones: [movs[0].observaciones, nota].filter(Boolean).join(' ') }));
      nuevo.metrosIniciales = m;
    }
    const fotos = tx.objectStore('fotos');
    if (blobs.fotoTela) {
      const id = await pedir(fotos.add({ blob: blobs.fotoTela, tipo: 'tela', fecha: ahora() }));
      if (r.fotoTelaId) await pedir(fotos.delete(r.fotoTelaId));
      nuevo.fotoTelaId = id;
    }
    if (blobs.fotoEtiqueta) {
      const id = await pedir(fotos.add({ blob: blobs.fotoEtiqueta, tipo: 'etiqueta', fecha: ahora() }));
      if (r.fotoEtiquetaId) await pedir(fotos.delete(r.fotoEtiquetaId));
      nuevo.fotoEtiquetaId = id;
    }
    nuevo.actualizado = ahora();
    await pedir(rolls.put(nuevo));
    return { ok: true, fotosReemplazadas: [blobs.fotoTela && r.fotoTelaId, blobs.fotoEtiqueta && r.fotoEtiquetaId].filter(Boolean) };
  });
}

async function contexto(tx, codigo) {
  const rollo = await pedir(tx.objectStore('rollos').get(codigo));
  if (!rollo) return null;
  const movs = await pedir(tx.objectStore('movimientos').index('rolloId').getAll(codigo));
  return { rollo, movs, tot: L.totalesDe(L.indexarTotales(movs), codigo) };
}

/** Ejecuta un plan de la lógica sobre un rollo, con el estado más reciente leído dentro de la transacción. */
async function operarRollo(codigo, planificar) {
  return transaccion(['rollos', 'movimientos', 'ubicaciones'], 'readwrite', async (tx) => {
    const ctx = await contexto(tx, codigo);
    if (!ctx) return falla('El rollo no existe.');
    const plan = planificar(ctx);
    if (!plan.ok) return plan;
    if (plan.rolloPatch) await pedir(tx.objectStore('rollos').put({ ...ctx.rollo, ...plan.rolloPatch, actualizado: ahora() }));
    for (const m of plan.movimientos) await pedir(tx.objectStore('movimientos').add(sinId(m)));
    if (plan.rolloPatch?.ubicacion) {
      const us = tx.objectStore('ubicaciones');
      const todas = await pedir(us.getAll());
      if (!todas.some((u) => L.normalizar(u.nombre) === L.normalizar(plan.rolloPatch.ubicacion))) await pedir(us.put({ nombre: plan.rolloPatch.ubicacion, activa: true }));
    }
    return plan;
  });
}

export const moverRollo = (codigo, nueva, observaciones) => operarRollo(codigo, (c) => L.planUbicacion({ rollo: c.rollo, nueva, observaciones }));
export const ajustarRollo = (codigo, o) => operarRollo(codigo, (c) => L.planAjuste({ rollo: c.rollo, tot: c.tot, ...o }));
export const devolverRollo = (codigo, o) => operarRollo(codigo, (c) => L.planDevolucion({ rollo: c.rollo, tot: c.tot, ...o }));
export const consumoDirecto = (codigo, o) => operarRollo(codigo, (c) => L.planConsumoDirecto({ rollo: c.rollo, tot: c.tot, ...o }));
export const bajaRollo = (codigo, motivo) => operarRollo(codigo, (c) => L.planBaja({ rollo: c.rollo, tot: c.tot, motivo }));

// ---------- Pedidos ----------

export async function guardarPedido(p) {
  const numero = String(p.numero || '').trim();
  if (!numero) return falla('Escribe el número de orden.');
  if (!String(p.modelo || '').trim()) return falla('Escribe el modelo o nombre de la prenda.');
  return transaccion(['pedidos'], 'readwrite', async (tx) => {
    const s = tx.objectStore('pedidos');
    const todos = await pedir(s.getAll());
    if (todos.some((x) => x.id !== p.id && L.normalizar(x.numero) === L.normalizar(numero))) return falla(`Ya existe un pedido con el número «${numero}».`);
    const limpio = {
      numero, modelo: String(p.modelo).trim(),
      fechaRecepcion: p.fechaRecepcion || L.hoyISO(), fechaEntrega: p.fechaEntrega || '',
      tallas: (p.tallas || []).filter((t) => String(t.talla).trim()).map((t) => ({ talla: String(t.talla).trim(), piezas: Number(t.piezas) || 0 })),
      telaPrincipal: { nombre: String(p.telaPrincipal?.nombre || '').trim(), color: String(p.telaPrincipal?.color || '').trim(), tono: String(p.telaPrincipal?.tono || '').trim() },
      requiereForro: !!p.requiereForro,
      forro: { nombre: String(p.forro?.nombre || '').trim(), color: String(p.forro?.color || '').trim(), tono: String(p.forro?.tono || '').trim() },
      aprobMuestra: p.aprobMuestra || 'no_aplica', aprobGraduacion: p.aprobGraduacion || 'no_aplica',
      prioridad: p.prioridad || 'normal', observaciones: String(p.observaciones || '').trim(),
    };
    if (p.id) {
      const previo = todos.find((x) => x.id === p.id);
      if (!previo) return falla('El pedido no existe.');
      await pedir(s.put({ ...previo, ...limpio, actualizado: ahora() }));
      return { ok: true, id: p.id };
    }
    const estado = p.estado || 'pendiente_revision';
    const id = await pedir(s.add({ ...limpio, estado, historialEstados: [{ fecha: ahora(), estado }], creado: ahora(), actualizado: ahora(), esDemo: !!p.esDemo }));
    return { ok: true, id };
  });
}

export async function cambiarEstadoPedido(id, estado) {
  return transaccion(['pedidos', 'reservas'], 'readwrite', async (tx) => {
    const s = tx.objectStore('pedidos');
    const p = await pedir(s.get(id));
    if (!p) return falla('El pedido no existe.');
    if (p.estado === estado) return { ok: true };
    if (estado === 'finalizado') {
      const rs = await pedir(tx.objectStore('reservas').index('pedidoId').getAll(id));
      const vivas = rs.filter((r) => r.estado === 'activa' || r.estado === 'entregada');
      if (vivas.length) return falla(`No se puede finalizar: quedan ${vivas.length} reserva(s) sin cerrar. Registra el consumo real o libera esas reservas primero.`);
    }
    await pedir(s.put({ ...p, estado, historialEstados: [...(p.historialEstados || []), { fecha: ahora(), estado }], actualizado: ahora() }));
    return { ok: true };
  });
}

export async function eliminarPedido(id) {
  return transaccion(['pedidos', 'trazos', 'reservas'], 'readwrite', async (tx) => {
    const rs = await pedir(tx.objectStore('reservas').index('pedidoId').getAll(id));
    if (rs.length) return falla('Este pedido tiene reservas en el historial de inventario, por lo que no se puede borrar. Márcalo como finalizado.');
    const tz = await pedir(tx.objectStore('trazos').index('pedidoId').getAll(id));
    for (const t of tz) await pedir(tx.objectStore('trazos').delete(t.id));
    await pedir(tx.objectStore('pedidos').delete(id));
    return { ok: true };
  });
}

// ---------- Trazos ----------

export async function guardarTrazo(t) {
  const errores = L.validarTrazo(t);
  if (errores.length) return falla(errores[0]);
  return transaccion(['trazos', 'pedidos', 'reservas'], 'readwrite', async (tx) => {
    const s = tx.objectStore('trazos');
    const pedido = await pedir(tx.objectStore('pedidos').get(t.pedidoId));
    if (!pedido) return falla('El pedido del trazo no existe.');
    const limpio = {
      pedidoId: t.pedidoId, modelo: String(t.modelo || pedido.modelo || '').trim(),
      material: t.material || 'principal',
      telaNombre: String(t.telaNombre).trim(), color: String(t.color || '').trim(), tono: String(t.tono || '').trim(),
      anchoM: L.redondear(t.anchoM), largoM: L.redondear(t.largoM), tendidos: Math.round(Number(t.tendidos)),
      tallas: (t.tallas || []).filter((x) => String(x.talla).trim()).map((x) => ({ talla: String(x.talla).trim(), piezas: Number(x.piezas) || 0 })),
      observaciones: String(t.observaciones || '').trim(),
    };
    limpio.consumoEstimado = L.consumoTrazo(limpio);
    if (t.id) {
      const rs = await pedir(tx.objectStore('reservas').index('trazoId').getAll(t.id));
      if (rs.some((r) => r.estado !== 'liberada')) return falla('Este trazo ya tiene material reservado o consumido. Libera las reservas pendientes si necesitas modificarlo.');
      const previo = await pedir(s.get(t.id));
      if (!previo) return falla('El trazo no existe.');
      await pedir(s.put({ ...previo, ...limpio, actualizado: ahora() }));
      return { ok: true, id: t.id };
    }
    const id = await pedir(s.add({ ...limpio, creado: ahora(), actualizado: ahora(), esDemo: !!t.esDemo }));
    if (pedido.estado === 'listo_trazo') {
      await pedir(tx.objectStore('pedidos').put({ ...pedido, estado: 'trazo_realizado', historialEstados: [...(pedido.historialEstados || []), { fecha: ahora(), estado: 'trazo_realizado' }], actualizado: ahora() }));
    }
    return { ok: true, id };
  });
}

export async function eliminarTrazo(id) {
  return transaccion(['trazos', 'reservas'], 'readwrite', async (tx) => {
    const rs = await pedir(tx.objectStore('reservas').index('trazoId').getAll(id));
    if (rs.some((r) => r.estado !== 'liberada')) return falla('Este trazo tiene material reservado o consumido; no se puede borrar. Libera primero las reservas pendientes.');
    await pedir(tx.objectStore('trazos').delete(id));
    return { ok: true };
  });
}

// ---------- Reservas y consumo ----------

/**
 * Reserva metros de uno o varios rollos para un trazo, todo o nada.
 * asignaciones: [{ codigo, metros }]
 * Rechaza si el trazo ya tiene cubierto lo que necesita (evita reservar dos veces).
 */
export async function reservarParaTrazo(trazoId, asignaciones) {
  return transaccion(['rollos', 'movimientos', 'reservas', 'trazos', 'pedidos'], 'readwrite', async (tx) => {
    const trazo = await pedir(tx.objectStore('trazos').get(trazoId));
    if (!trazo) return falla('El trazo no existe.');
    const pedido = await pedir(tx.objectStore('pedidos').get(trazo.pedidoId));
    const reservasTrazo = await pedir(tx.objectStore('reservas').index('trazoId').getAll(trazoId));

    const porRollo = new Map();
    for (const a of asignaciones) {
      const cm = L.aCm(a.metros);
      if (cm > 0) porRollo.set(a.codigo, (porRollo.get(a.codigo) || 0) + cm);
    }
    if (!porRollo.size) return falla('Indica cuántos metros reservar de cada rollo.');

    const necesarioCm = L.aCm(L.consumoTrazo(trazo));
    const cubiertoCm = L.aCm(L.cubiertoPorReservas(reservasTrazo, trazoId));
    const nuevoCm = [...porRollo.values()].reduce((s, x) => s + x, 0);
    if (cubiertoCm + nuevoCm > necesarioCm) {
      return falla(cubiertoCm >= necesarioCm
        ? 'Este trazo ya tiene reservado todo el material que necesita.'
        : `Este trazo necesita ${L.formatoM((necesarioCm - cubiertoCm) / 100)} m más y estás intentando reservar ${L.formatoM(nuevoCm / 100)} m.`);
    }

    // 1) planear todo (solo lectura); si algo falla, no se escribe nada
    const planes = [];
    for (const [codigo, cm] of porRollo) {
      const ctx = await contexto(tx, codigo);
      if (!ctx) return falla(`El rollo ${codigo} no existe.`);
      const plan = L.planReserva({ rollo: ctx.rollo, tot: ctx.tot, metros: cm / 100, pedidoId: trazo.pedidoId, trazoId });
      if (!plan.ok) return plan;
      planes.push(plan);
    }
    // 2) escribir
    for (const plan of planes) {
      const reservaId = await pedir(tx.objectStore('reservas').add(plan.reserva));
      for (const m of plan.movimientos) await pedir(tx.objectStore('movimientos').add(sinId({ ...m, reservaId })));
    }
    // 3) si todos los trazos del pedido quedaron cubiertos, el pedido pasa a «Material reservado»
    if (pedido && !['entregado_corte', 'finalizado', 'material_reservado'].includes(pedido.estado)) {
      const trazosPedido = await pedir(tx.objectStore('trazos').index('pedidoId').getAll(pedido.id));
      const reservasPedido = await pedir(tx.objectStore('reservas').index('pedidoId').getAll(pedido.id));
      const todosCubiertos = trazosPedido.every((t) => L.aCm(L.cubiertoPorReservas(reservasPedido, t.id)) >= L.aCm(L.consumoTrazo(t)));
      if (todosCubiertos) {
        await pedir(tx.objectStore('pedidos').put({ ...pedido, estado: 'material_reservado', historialEstados: [...(pedido.historialEstados || []), { fecha: ahora(), estado: 'material_reservado' }], actualizado: ahora() }));
      }
    }
    return { ok: true, reservas: planes.length };
  });
}

export async function liberarReserva(reservaId, motivo) {
  return transaccion(['rollos', 'movimientos', 'reservas', 'pedidos', 'trazos'], 'readwrite', async (tx) => {
    const reserva = await pedir(tx.objectStore('reservas').get(reservaId));
    if (!reserva) return falla('La reserva no existe.');
    const ctx = await contexto(tx, reserva.rolloId);
    const plan = L.planLiberar({ reserva, rollo: ctx?.rollo, motivo });
    if (!plan.ok) return plan;
    await pedir(tx.objectStore('reservas').put({ ...reserva, ...plan.reservaPatch }));
    for (const m of plan.movimientos) await pedir(tx.objectStore('movimientos').add(sinId(m)));
    // Si el pedido estaba «Material reservado» y ya no está todo cubierto, regresa a «Trazo realizado».
    const pedido = reserva.pedidoId != null ? await pedir(tx.objectStore('pedidos').get(reserva.pedidoId)) : null;
    if (pedido && pedido.estado === 'material_reservado') {
      const trazos = await pedir(tx.objectStore('trazos').index('pedidoId').getAll(pedido.id));
      const reservas = await pedir(tx.objectStore('reservas').index('pedidoId').getAll(pedido.id));
      const cubierto = trazos.length > 0 && trazos.every((t) => L.aCm(L.cubiertoPorReservas(reservas, t.id)) >= L.aCm(L.consumoTrazo(t)));
      if (!cubierto) {
        await pedir(tx.objectStore('pedidos').put({ ...pedido, estado: 'trazo_realizado', historialEstados: [...(pedido.historialEstados || []), { fecha: ahora(), estado: 'trazo_realizado' }], actualizado: ahora() }));
      }
    }
    return plan;
  });
}

export async function entregarACorte(pedidoId) {
  return transaccion(['movimientos', 'reservas', 'pedidos'], 'readwrite', async (tx) => {
    const pedido = await pedir(tx.objectStore('pedidos').get(pedidoId));
    if (!pedido) return falla('El pedido no existe.');
    const rs = (await pedir(tx.objectStore('reservas').index('pedidoId').getAll(pedidoId))).filter((r) => r.estado === 'activa');
    if (!rs.length) return falla('Este pedido no tiene material reservado pendiente de entregar.');
    const planes = rs.map((reserva) => ({ reserva, plan: L.planEntregaCorte({ reserva }) }));
    const mala = planes.find((x) => !x.plan.ok);
    if (mala) return mala.plan; // nada se escribió todavía
    for (const { reserva, plan } of planes) {
      await pedir(tx.objectStore('reservas').put({ ...reserva, ...plan.reservaPatch }));
      for (const m of plan.movimientos) await pedir(tx.objectStore('movimientos').add(sinId(m)));
    }
    await pedir(tx.objectStore('pedidos').put({ ...pedido, estado: 'entregado_corte', historialEstados: [...(pedido.historialEstados || []), { fecha: ahora(), estado: 'entregado_corte' }], actualizado: ahora() }));
    return { ok: true, reservas: rs.length };
  });
}

export async function registrarConsumo(reservaId, { reales, observaciones, confirmado }) {
  return transaccion(['rollos', 'movimientos', 'reservas'], 'readwrite', async (tx) => {
    const reserva = await pedir(tx.objectStore('reservas').get(reservaId));
    if (!reserva) return falla('La reserva no existe.');
    const ctx = await contexto(tx, reserva.rolloId);
    if (!ctx) return falla('El rollo de esta reserva no existe.');
    const plan = L.planConsumo({ reserva, tot: ctx.tot, reales, observaciones, confirmado });
    if (!plan.ok) return plan;
    await pedir(tx.objectStore('reservas').put({ ...reserva, ...plan.reservaPatch }));
    for (const m of plan.movimientos) await pedir(tx.objectStore('movimientos').add(sinId(m)));
    return plan;
  });
}

// ---------- Respaldo y restauración ----------

const ALMACENES = ['meta', 'rollos', 'movimientos', 'reservas', 'pedidos', 'trazos', 'fotos', 'ubicaciones'];

function blobADataUrl(blob) {
  return new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = () => rej(f.error); f.readAsDataURL(blob); });
}

export async function exportarRespaldo({ conFotos = true } = {}) {
  const db = await abrirDB();
  const tx = db.transaction(ALMACENES, 'readonly');
  const todo = await Promise.all(ALMACENES.map((n) => pedir(tx.objectStore(n).getAll())));
  const d = Object.fromEntries(ALMACENES.map((n, i) => [n, todo[i]]));
  const fotos = [];
  if (conFotos) for (const f of d.fotos) fotos.push({ id: f.id, tipo: f.tipo, fecha: f.fecha, dataUrl: await blobADataUrl(f.blob) });
  const respaldo = {
    app: 'inventario-textil', formato: L.VERSION_FORMATO, version: APP_VERSION, fecha: ahora(),
    datos: Object.fromEntries(L.TABLAS.map((t) => [t, d[t]])),
    meta: d.meta,
    fotos,
    incluyeFotos: conFotos,
  };
  return respaldo;
}

export async function marcarRespaldoHecho() {
  return transaccion(['meta'], 'readwrite', async (tx) => {
    await pedir(tx.objectStore('meta').put({ clave: 'ultimoRespaldo', valor: ahora() }));
    return { ok: true };
  });
}

/** Reemplaza TODO por el contenido del respaldo, en una sola transacción: o queda todo, o queda lo anterior. */
export async function restaurarRespaldo(obj) {
  const v = L.validarRespaldo(obj);
  if (!v.ok) return falla(v.errores.join(' '));
  const fotos = [];
  for (const f of obj.fotos || []) {
    const blob = await (await fetch(f.dataUrl)).blob();
    fotos.push({ id: f.id, tipo: f.tipo, fecha: f.fecha, blob });
  }
  return transaccion(ALMACENES, 'readwrite', async (tx) => {
    for (const n of ALMACENES) await pedir(tx.objectStore(n).clear());
    for (const t of L.TABLAS) for (const reg of obj.datos[t]) await pedir(tx.objectStore(t).put(reg));
    for (const m of obj.meta || []) await pedir(tx.objectStore('meta').put(m));
    for (const f of fotos) await pedir(tx.objectStore('fotos').put(f));
    for (const [id] of _urls) olvidarUrlFoto(id);
    return { ok: true, conteos: v.conteos, integridad: v.integridad };
  });
}

export async function borrarTodo() {
  return transaccion(ALMACENES, 'readwrite', async (tx) => {
    for (const n of ALMACENES) await pedir(tx.objectStore(n).clear());
    for (const [id] of _urls) olvidarUrlFoto(id);
    return { ok: true };
  });
}

/** Borra solo los registros marcados como datos de prueba. Se niega si algo real depende de ellos. */
export async function borrarDatosDemo() {
  return transaccion(['rollos', 'movimientos', 'reservas', 'pedidos', 'trazos'], 'readwrite', async (tx) => {
    const g = (n) => pedir(tx.objectStore(n).getAll());
    const [rollos, movs, reservas, pedidos, trazos] = await Promise.all(['rollos', 'movimientos', 'reservas', 'pedidos', 'trazos'].map(g));
    const demoRollos = new Set(rollos.filter((r) => r.esDemo).map((r) => r.codigo));
    if (movs.some((m) => !m.esDemo && demoRollos.has(m.rolloId)) || reservas.some((r) => !r.esDemo && demoRollos.has(r.rolloId))) {
      return falla('Hay movimientos o reservas reales ligados a rollos de prueba; por seguridad no se borró nada.');
    }
    let n = 0;
    for (const m of movs) if (m.esDemo) { await pedir(tx.objectStore('movimientos').delete(m.id)); n++; }
    for (const r of reservas) if (r.esDemo) await pedir(tx.objectStore('reservas').delete(r.id));
    for (const t of trazos) if (t.esDemo) await pedir(tx.objectStore('trazos').delete(t.id));
    for (const p of pedidos) if (p.esDemo) await pedir(tx.objectStore('pedidos').delete(p.id));
    for (const r of rollos) if (r.esDemo) await pedir(tx.objectStore('rollos').delete(r.codigo));
    return { ok: true, rollos: demoRollos.size, movimientos: n };
  });
}

// ---------- Almacenamiento del navegador ----------

export async function estadoAlmacenamiento() {
  const out = { persistente: null, usado: null, cuota: null };
  try { if (navigator.storage?.persisted) out.persistente = await navigator.storage.persisted(); } catch { /* sin soporte */ }
  try { if (navigator.storage?.estimate) { const e = await navigator.storage.estimate(); out.usado = e.usage; out.cuota = e.quota; } } catch { /* sin soporte */ }
  return out;
}
export async function pedirPersistencia() {
  try { return navigator.storage?.persist ? await navigator.storage.persist() : false; } catch { return false; }
}
