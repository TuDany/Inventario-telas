// db.js — Almacenamiento permanente (IndexedDB) y operaciones atómicas.
//
// Dónde viven los datos: en IndexedDB del navegador Chrome de este teléfono, ligado a la dirección (URL) de la app.
// Reglas de seguridad de esta capa:
//   * Toda operación que mueve metros ocurre dentro de UNA transacción y vuelve a leer el estado dentro de ella.
//     Si dos toques llegan casi a la vez, el segundo ve el resultado del primero y se rechaza.
//   * Los movimientos nunca se editan ni se borran (solo los datos de prueba, con su botón propio).
//   * Las migraciones de versión solo AGREGAN almacenes y campos; jamás borran datos.
//   * Los folios salen de un contador que solo avanza: nunca se repiten ni se reutilizan.

import * as L from './logica.js';

const NOMBRE_DB = 'inventario-textil';
const VERSION_DB = 2;
export const APP_VERSION = '0.2.0-beta';

const CONFIG_BASE = { umbralPocoM: 5, diasAlerta: 3, prefijo: 'ROL', recibioPorDefecto: '', urlBase: '' };

let _db = null;
let _abriendo = null;

export function abrirDB() {
  if (_db) return Promise.resolve(_db);
  _abriendo = _abriendo || new Promise((resolve, reject) => {
    const rq = indexedDB.open(NOMBRE_DB, VERSION_DB);
    let falloMigracion = null;
    rq.onupgradeneeded = (ev) => {
      migrar(rq.result, rq.transaction, ev.oldVersion).catch((e) => {
        falloMigracion = e;
        try { rq.transaction.abort(); } catch { /* ya cancelada */ }
      });
    };
    rq.onsuccess = () => {
      _db = rq.result;
      _db.onversionchange = () => { _db.close(); _db = null; };
      resolve(_db);
    };
    rq.onerror = () => reject(falloMigracion || rq.error || new Error('No se pudo abrir la base de datos.'));
    rq.onblocked = () => reject(new Error('Hay otra pestaña de la app abierta con una versión anterior. Ciérrala y vuelve a intentar.'));
  }).finally(() => { _abriendo = null; });
  return _abriendo;
}

async function migrar(db, tx, desde) {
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
  if (desde < 2) {
    db.createObjectStore('faltantes', { keyPath: 'id', autoIncrement: true }).createIndex('pedidoId', 'pedidoId');
    db.createObjectStore('entregas', { keyPath: 'id', autoIncrement: true }).createIndex('pedidoId', 'pedidoId');
    db.createObjectStore('muestras', { keyPath: 'id', autoIncrement: true });
    if (desde >= 1) await migrarDatosV2(tx);
  }
}

/** Actualiza los datos de la versión anterior. Guarda antes una copia exacta de cómo estaban. */
async function migrarDatosV2(tx) {
  const g = (n) => pedir(tx.objectStore(n).getAll());
  const [rollos, movimientos, reservas, pedidos, trazos, ubicaciones] = await Promise.all(L.TABLAS_V1.map(g));
  const meta = tx.objectStore('meta');
  const fecha = ahora();
  await pedir(meta.put({ clave: 'copiaAntesDeV2', valor: { fecha, datos: { rollos, movimientos, reservas, pedidos, trazos, ubicaciones } } }));
  const nuevos = L.asignarFolios(pedidos.map((p) => L.migrarPedido(p)), {}, new Date().getFullYear());
  for (const p of nuevos.pedidos) await pedir(tx.objectStore('pedidos').put(p));
  await pedir(meta.put({ clave: 'contadorFolio', valor: nuevos.contadores }));
  const [r2, m2, rs2, p2, t2] = await Promise.all(['rollos', 'movimientos', 'reservas', 'pedidos', 'trazos'].map(g));
  const conteo = (r, m, rs, p, t) => ({ rollos: r.length, movimientos: m.length, reservas: rs.length, pedidos: p.length, trazos: t.length });
  const antes = conteo(rollos, movimientos, reservas, pedidos, trazos), despues = conteo(r2, m2, rs2, p2, t2);
  if (JSON.stringify(antes) !== JSON.stringify(despues)) throw new Error('La actualización no conservó todos los registros, así que se canceló. Tus datos siguen como estaban.');
  const metros = (movs) => { let f = 0, c = 0; for (const t of L.indexarTotales(movs).values()) { f += t.fCm; c += t.rCm; } return { fisico: f / 100, comprometido: c / 100 }; };
  await pedir(meta.put({ clave: 'informeActualizacion', valor: { fecha, antes, despues, metros: metros(m2), visto: false } }));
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
const leerMeta = async (tx, clave) => (await pedir(tx.objectStore('meta').get(clave)))?.valor;
const ponerMeta = (tx, clave, valor) => pedir(tx.objectStore('meta').put({ clave, valor }));
const conHistorial = (p, estado, extra = {}) => ({ ...p, estado, historialEstados: [...(p.historialEstados || []), { fecha: ahora(), estado, ...extra }], actualizado: ahora() });

// ---------- Lectura general ----------

const LEIBLES = [...L.TABLAS, 'meta'];

export async function cargarTodo() {
  const db = await abrirDB();
  const tx = db.transaction(LEIBLES, 'readonly');
  const todo = await Promise.all(LEIBLES.map((n) => pedir(tx.objectStore(n).getAll())));
  const d = Object.fromEntries(LEIBLES.map((n, i) => [n, todo[i]]));
  const m = Object.fromEntries(d.meta.map((x) => [x.clave, x.valor]));
  delete d.meta;
  return {
    ...d,
    config: { ...CONFIG_BASE, ...(m.config || {}) },
    ultimoRespaldo: m.ultimoRespaldo || null,
    informeActualizacion: m.informeActualizacion || null,
    hayCopiaPrevia: !!m.copiaAntesDeV2,
    mapaTot: L.indexarTotales(d.movimientos),
  };
}

export async function guardarConfig(cambios) {
  return transaccion(['meta'], 'readwrite', async (tx) => {
    const act = (await leerMeta(tx, 'config')) || {};
    await ponerMeta(tx, 'config', { ...CONFIG_BASE, ...act, ...cambios });
    return { ok: true };
  });
}

export async function marcarInformeVisto() {
  return transaccion(['meta'], 'readwrite', async (tx) => {
    const i = await leerMeta(tx, 'informeActualizacion');
    if (i) await ponerMeta(tx, 'informeActualizacion', { ...i, visto: true });
    return { ok: true };
  });
}

// ---------- Fotos ----------
// Cada registro: { id, blob, mini?, tipo, fecha }. Las fotos se preparan ANTES de abrir la transacción.

const _urls = new Map();
async function urlDe(id, campo) {
  if (!id) return null;
  const k = `${id}:${campo}`;
  if (_urls.has(k)) return _urls.get(k);
  const db = await abrirDB();
  const rec = await pedir(db.transaction('fotos').objectStore('fotos').get(id));
  if (!rec) return null;
  const u = URL.createObjectURL(rec[campo] || rec.blob);
  _urls.set(k, u);
  return u;
}
export const urlFoto = (id) => urlDe(id, 'blob');
export const urlMini = (id) => urlDe(id, 'mini');
export async function blobFoto(id) {
  const db = await abrirDB();
  return (await pedir(db.transaction('fotos').objectStore('fotos').get(id)))?.blob || null;
}
export function olvidarUrlFoto(id) {
  for (const c of ['blob', 'mini']) { const k = `${id}:${c}`; const u = _urls.get(k); if (u) { URL.revokeObjectURL(u); _urls.delete(k); } }
}
function olvidarTodas() { for (const u of _urls.values()) URL.revokeObjectURL(u); _urls.clear(); }

/** foto: Blob o { blob, mini }. */
async function ponerFoto(tx, foto, tipo, extra = {}) {
  if (!foto) return null;
  const { blob, mini } = foto instanceof Blob ? { blob: foto } : foto;
  return pedir(tx.objectStore('fotos').add({ blob, ...(mini ? { mini } : {}), tipo, fecha: ahora(), ...extra }));
}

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
async function recordarUbicacion(tx, nombre) {
  if (!nombre) return;
  const us = tx.objectStore('ubicaciones');
  const todas = await pedir(us.getAll());
  if (!todas.some((u) => L.normalizar(u.nombre) === L.normalizar(nombre))) await pedir(us.put({ nombre, activa: true }));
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
export async function crearRollo(datos, fotos = {}, opciones = {}) {
  const e = validarDatosRollo(datos);
  if (e) return falla(e);
  return transaccion(['meta', 'rollos', 'movimientos', 'fotos', 'ubicaciones'], 'readwrite', async (tx) => {
    const rolls = tx.objectStore('rollos');
    let codigo = opciones.codigo;
    if (!codigo) {
      const cfg = (await leerMeta(tx, 'config')) || {};
      const prefijo = String(cfg.prefijo || CONFIG_BASE.prefijo).trim() || CONFIG_BASE.prefijo;
      let n = (await leerMeta(tx, 'contadorRollo')) || 0;
      do { n += 1; codigo = `${prefijo}-${String(n).padStart(4, '0')}`; } while (await pedir(rolls.get(codigo)));
      await ponerMeta(tx, 'contadorRollo', n);
    } else if (await pedir(rolls.get(codigo))) {
      return falla(`Ya existe un rollo con el código ${codigo}.`);
    }
    const fotoTelaId = await ponerFoto(tx, fotos.fotoTela, 'tela');
    const fotoEtiquetaId = await ponerFoto(tx, fotos.fotoEtiqueta, 'etiqueta');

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
    await recordarUbicacion(tx, rollo.ubicacion);
    return { ok: true, codigo };
  });
}

export async function editarRollo(codigo, cambios, fotosNuevas = {}) {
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
    const reemplazadas = [];
    for (const [clave, campo, tipo] of [['fotoTela', 'fotoTelaId', 'tela'], ['fotoEtiqueta', 'fotoEtiquetaId', 'etiqueta']]) {
      if (!fotosNuevas[clave]) continue;
      nuevo[campo] = await ponerFoto(tx, fotosNuevas[clave], tipo);
      if (r[campo]) { await pedir(tx.objectStore('fotos').delete(r[campo])); reemplazadas.push(r[campo]); }
    }
    nuevo.actualizado = ahora();
    await pedir(rolls.put(nuevo));
    return { ok: true, fotosReemplazadas: reemplazadas };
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
    await recordarUbicacion(tx, plan.rolloPatch?.ubicacion);
    return plan;
  });
}

export const moverRollo = (codigo, nueva, observaciones) => operarRollo(codigo, (c) => L.planUbicacion({ rollo: c.rollo, nueva, observaciones }));
export const ajustarRollo = (codigo, o) => operarRollo(codigo, (c) => L.planAjuste({ rollo: c.rollo, tot: c.tot, ...o }));
export const devolverRollo = (codigo, o) => operarRollo(codigo, (c) => L.planDevolucion({ rollo: c.rollo, tot: c.tot, ...o }));
export const consumoDirecto = (codigo, o) => operarRollo(codigo, (c) => L.planConsumoDirecto({ rollo: c.rollo, tot: c.tot, ...o }));
export const bajaRollo = (codigo, motivo) => operarRollo(codigo, (c) => L.planBaja({ rollo: c.rollo, tot: c.tot, motivo }));

// ---------- Pedidos ----------

/**
 * Crea (al confirmar) o edita un pedido.
 * Al crear se generan el folio y el código del QR; al editar se conservan siempre.
 * fotoHoja: { blob, mini } con la fotografía original de la hoja.
 */
export async function guardarPedido(p, { fotoHoja = null } = {}) {
  const t = (k) => String(p[k] ?? '').trim();
  const renglones = L.limpiarRenglones(p.renglones);
  const materiales = L.limpiarMateriales(p.materiales);
  if (!t('modelo') && !t('patron')) return falla('Escribe al menos el modelo o el patrón.');
  return transaccion(['meta', 'pedidos', 'fotos'], 'readwrite', async (tx) => {
    const s = tx.objectStore('pedidos');
    const todos = await pedir(s.getAll());
    const limpio = {
      patron: t('patron'), modelo: t('modelo'), maquilero: t('maquilero'), descripcion: t('descripcion'),
      fechaRecepcion: p.fechaRecepcion || L.hoyISO(), fechaEntrega: p.fechaEntrega || '',
      renglones, materiales, ...L.derivarPedido({ renglones, materiales }),
      aprobMuestra: p.aprobMuestra || 'no_aplica', aprobGraduacion: p.aprobGraduacion || 'no_aplica',
      prioridad: p.prioridad || 'normal', observaciones: t('observaciones'),
      porConfirmar: (p.porConfirmar || []).map((x) => String(x).trim()).filter(Boolean),
    };
    if (p.id) {
      const previo = todos.find((x) => x.id === p.id);
      if (!previo) return falla('El pedido no existe.');
      const nuevo = { ...previo, ...limpio, actualizado: ahora() };
      if (p.muestraIds) nuevo.muestraIds = [...new Set(p.muestraIds)];
      if (fotoHoja) nuevo.fotoHojaId = await ponerFoto(tx, fotoHoja, 'hoja');   // la anterior se conserva
      if (fotoHoja && previo.fotoHojaId) nuevo.fotosHojaAnteriores = [...(previo.fotosHojaAnteriores || []), previo.fotoHojaId];
      await pedir(s.put(nuevo));
      return { ok: true, id: p.id, folio: previo.folio };
    }
    const esDemo = !!p.esDemo;
    const anio = new Date().getFullYear();
    const sig = L.siguienteFolio(L.unirContadores(await leerMeta(tx, 'contadorFolio'), L.contadoresDePedidos(todos)), anio, todos.map((x) => x.folio), esDemo);
    await ponerMeta(tx, 'contadorFolio', sig.contadores);
    let uid = p.uid || L.nuevoUid();
    while (todos.some((x) => x.uid === uid)) uid = L.nuevoUid();
    const estado = p.estado || 'recibido';
    const id = await pedir(s.add({
      ...limpio, folio: sig.folio, numero: sig.folio, uid, estado, historialEstados: [{ fecha: ahora(), estado }],
      fotoHojaId: await ponerFoto(tx, fotoHoja, 'hoja'), muestraIds: [...new Set(p.muestraIds || [])], textoLeido: String(p.textoLeido || ''),
      creado: ahora(), actualizado: ahora(), esDemo,
    }));
    return { ok: true, id, folio: sig.folio, uid };
  });
}

export async function cambiarEstadoPedido(id, estado) {
  return transaccion(['pedidos', 'reservas', 'faltantes'], 'readwrite', async (tx) => {
    const s = tx.objectStore('pedidos');
    const p = await pedir(s.get(id));
    if (!p) return falla('El pedido no existe.');
    if (p.estado === estado) return { ok: true };
    if (estado === 'finalizado') {
      const rs = await pedir(tx.objectStore('reservas').index('pedidoId').getAll(id));
      const vivas = rs.filter((r) => r.estado === 'activa' || r.estado === 'entregada');
      if (vivas.length) return falla(`No se puede finalizar: quedan ${vivas.length} compromiso(s) de tela sin cerrar. Registra el consumo real o libéralos primero.`);
      const fs = await pedir(tx.objectStore('faltantes').index('pedidoId').getAll(id));
      const abiertos = fs.filter((f) => f.estado === 'abierto').length;
      if (abiertos) return falla(`No se puede finalizar: hay ${abiertos} faltante(s) sin resolver.`);
    }
    await pedir(s.put(conHistorial(p, estado)));
    return { ok: true };
  });
}

export async function eliminarPedido(id) {
  return transaccion(['pedidos', 'trazos', 'reservas', 'entregas', 'faltantes', 'fotos'], 'readwrite', async (tx) => {
    const de = (n) => pedir(tx.objectStore(n).index('pedidoId').getAll(id));
    if ((await de('reservas')).length) return falla('Este pedido tiene compromisos en el historial de inventario, por lo que no se puede borrar. Márcalo como finalizado.');
    if ((await de('entregas')).length || (await de('faltantes')).length) return falla('Este pedido ya tiene entregas a corte o faltantes registrados; se conserva como historial. Márcalo como finalizado.');
    const p = await pedir(tx.objectStore('pedidos').get(id));
    if (!p) return falla('El pedido no existe.');
    for (const t of await de('trazos')) await pedir(tx.objectStore('trazos').delete(t.id));
    for (const f of [p.fotoHojaId, ...(p.fotosHojaAnteriores || [])].filter(Boolean)) { await pedir(tx.objectStore('fotos').delete(f)); olvidarUrlFoto(f); }
    await pedir(tx.objectStore('pedidos').delete(id));
    return { ok: true };
  });
}

export async function relacionarMuestra(pedidoId, muestraId, relacionar = true) {
  return transaccion(['pedidos', 'muestras'], 'readwrite', async (tx) => {
    const p = await pedir(tx.objectStore('pedidos').get(pedidoId));
    if (!p) return falla('El pedido no existe.');
    if (relacionar && !(await pedir(tx.objectStore('muestras').get(muestraId)))) return falla('La muestra no existe.');
    const set = new Set(p.muestraIds || []);
    if (relacionar) set.add(muestraId); else set.delete(muestraId);
    await pedir(tx.objectStore('pedidos').put({ ...p, muestraIds: [...set], actualizado: ahora() }));
    return { ok: true };
  });
}

// ---------- Entrega del expediente a corte ----------

/**
 * Registra que el EXPEDIENTE (hoja, trazo, muestra y pedacitos de tela) salió hacia corte.
 * No mueve rollos, no descuenta metros y no cambia los compromisos: lo comprometido sigue comprometido.
 */
export async function entregarACorte(pedidoId, { cortador, observaciones = '', repetir = false }) {
  const nombre = String(cortador || '').trim();
  if (!nombre) return falla('Escribe el nombre del cortador.');
  return transaccion(['pedidos', 'entregas', 'reservas'], 'readwrite', async (tx) => {
    const p = await pedir(tx.objectStore('pedidos').get(pedidoId));
    if (!p) return falla('El pedido no existe.');
    if (p.estado === 'finalizado') return falla('El pedido ya está finalizado.');
    const previas = await pedir(tx.objectStore('entregas').index('pedidoId').getAll(pedidoId));
    if (previas.some((e) => Date.now() - new Date(e.fecha).getTime() < 15000)) return falla('Esta entrega ya se registró hace unos segundos.');
    if (previas.length && !repetir) {
      const u = previas[previas.length - 1];
      return { ok: false, requiereConfirmacion: true, avisos: [`Este expediente ya se entregó a ${u.cortador} el ${new Date(u.fecha).toLocaleString('es-MX')}.`, '¿Registrar otra entrega?'] };
    }
    const comprometidos = (await pedir(tx.objectStore('reservas').index('pedidoId').getAll(pedidoId))).filter((r) => r.estado === 'activa' || r.estado === 'entregada').map((r) => ({ rolloId: r.rolloId, metros: r.metros }));
    const entrega = { pedidoId, folio: p.folio, cortador: nombre, observaciones: String(observaciones).trim(), fecha: ahora(), comprometidos, esDemo: !!p.esDemo };
    const id = await pedir(tx.objectStore('entregas').add(entrega));
    const estado = L.ESTADOS_FALTANTE.includes(p.estado) ? p.estado : 'entregado_corte';
    await pedir(tx.objectStore('pedidos').put(conHistorial(p, estado, { nota: `Entregado a ${nombre}` })));
    return { ok: true, id, entrega };
  });
}

// ---------- Faltantes ----------

export async function reportarFaltante(pedidoId, d) {
  const descripcion = String(d.descripcion || '').trim();
  const material = String(d.material || '').trim();
  if (!material && !descripcion) return falla('Indica qué material falta o descríbelo.');
  const metros = d.metros === '' || d.metros === null || d.metros === undefined ? null : Number(d.metros);
  if (metros !== null && !(metros > 0)) return falla('Los metros faltantes deben ser un número mayor que cero, o déjalo vacío si no se sabe.');
  return transaccion(['pedidos', 'faltantes'], 'readwrite', async (tx) => {
    const p = await pedir(tx.objectStore('pedidos').get(pedidoId));
    if (!p) return falla('El pedido no existe.');
    const estadoNuevo = d.corteIncompleto ? 'corte_incompleto' : 'con_faltante';
    const txt = (k) => String(d[k] || '').trim();
    const id = await pedir(tx.objectStore('faltantes').add({
      pedidoId, folio: p.folio, material, tipo: d.tipo || 'principal', tela: txt('tela'), color: txt('color'), tono: txt('tono'), forro: txt('forro'),
      metros: metros === null ? null : L.redondear(metros), rolloId: txt('rolloId'), descripcion, fecha: ahora(), estado: 'abierto',
      estadoPrevio: L.ESTADOS_FALTANTE.includes(p.estado) ? null : p.estado, esDemo: !!p.esDemo,
    }));
    await pedir(tx.objectStore('pedidos').put(conHistorial({ ...p, estado: p.estado === 'finalizado' ? 'corte_incompleto' : p.estado }, estadoNuevo, { nota: 'Faltante reportado' })));
    return { ok: true, id };
  });
}

/**
 * Cierra un faltante. comprometer: [{ codigo, metros }] aparta metros adicionales de otros rollos (opcional).
 */
export async function resolverFaltante(faltanteId, { tipo, observaciones = '', rollos = [], comprometer = [], estadoDespues }) {
  if (!L.SOLUCIONES_FALTANTE.some(([k]) => k === tipo)) return falla('Elige cómo se resolvió.');
  return transaccion(['pedidos', 'faltantes', 'rollos', 'movimientos', 'reservas'], 'readwrite', async (tx) => {
    const fs = tx.objectStore('faltantes');
    const f = await pedir(fs.get(faltanteId));
    if (!f) return falla('El faltante no existe.');
    if (f.estado !== 'abierto') return falla('Este faltante ya está resuelto.');
    const p = await pedir(tx.objectStore('pedidos').get(f.pedidoId));
    if (!p) return falla('El pedido no existe.');
    const planes = [];
    for (const c of comprometer.filter((x) => Number(x.metros) > 0)) {
      const ctx = await contexto(tx, c.codigo);
      if (!ctx) return falla(`El rollo ${c.codigo} no existe.`);
      const plan = L.planReserva({ rollo: ctx.rollo, tot: ctx.tot, metros: c.metros, pedidoId: p.id, trazoId: null, observaciones: 'Para resolver un faltante' });
      if (!plan.ok) return plan;
      planes.push(plan);
    }
    for (const plan of planes) {
      const reservaId = await pedir(tx.objectStore('reservas').add({ ...plan.reserva, faltanteId }));
      for (const m of plan.movimientos) await pedir(tx.objectStore('movimientos').add(sinId({ ...m, reservaId })));
    }
    const involucrados = [...new Set([...rollos, ...planes.map((x) => x.reserva.rolloId)].filter(Boolean))];
    await pedir(fs.put({ ...f, estado: 'resuelto', resolucion: { tipo, observaciones: String(observaciones).trim(), rollos: involucrados, comprometido: comprometer.filter((x) => Number(x.metros) > 0), fecha: ahora() } }));
    const abiertos = (await pedir(fs.index('pedidoId').getAll(p.id))).filter((x) => x.estado === 'abierto');
    if (!abiertos.length && L.ESTADOS_FALTANTE.includes(p.estado) && estadoDespues && estadoDespues !== 'finalizado') {
      await pedir(tx.objectStore('pedidos').put(conHistorial(p, estadoDespues, { nota: 'Faltante resuelto' })));
    }
    return { ok: true, quedan: abiertos.length };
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
      tallas: L.limpiarTallas(t.tallas),
      observaciones: String(t.observaciones || '').trim(),
    };
    limpio.consumoEstimado = L.consumoTrazo(limpio);
    if (t.id) {
      const rs = await pedir(tx.objectStore('reservas').index('trazoId').getAll(t.id));
      if (rs.some((r) => r.estado !== 'liberada')) return falla('Este trazo ya tiene material comprometido o consumido. Libera los compromisos pendientes si necesitas modificarlo.');
      const previo = await pedir(s.get(t.id));
      if (!previo) return falla('El trazo no existe.');
      await pedir(s.put({ ...previo, ...limpio, actualizado: ahora() }));
      return { ok: true, id: t.id };
    }
    const id = await pedir(s.add({ ...limpio, creado: ahora(), actualizado: ahora(), esDemo: !!(t.esDemo || pedido.esDemo) }));
    if (['recibido', 'pendiente_revision', 'listo_trazo'].includes(pedido.estado)) await pedir(tx.objectStore('pedidos').put(conHistorial(pedido, 'trazo_realizado')));
    return { ok: true, id };
  });
}

export async function eliminarTrazo(id) {
  return transaccion(['trazos', 'reservas'], 'readwrite', async (tx) => {
    const rs = await pedir(tx.objectStore('reservas').index('trazoId').getAll(id));
    if (rs.some((r) => r.estado !== 'liberada')) return falla('Este trazo tiene material comprometido o consumido; no se puede borrar. Libera primero los compromisos pendientes.');
    await pedir(tx.objectStore('trazos').delete(id));
    return { ok: true };
  });
}

// ---------- Compromisos y consumo ----------

const ANTES_DE_COMPROMETER = ['recibido', 'pendiente_revision', 'pendiente_material', 'listo_trazo', 'trazo_realizado', 'pendiente_muestra', 'pendiente_graduacion'];

async function todosCubiertos(tx, pedidoId) {
  const trazos = await pedir(tx.objectStore('trazos').index('pedidoId').getAll(pedidoId));
  const reservas = await pedir(tx.objectStore('reservas').index('pedidoId').getAll(pedidoId));
  return trazos.length > 0 && trazos.every((t) => L.aCm(L.cubiertoPorReservas(reservas, t.id)) >= L.aCm(L.consumoTrazo(t)));
}

/**
 * Compromete metros de uno o varios rollos para un trazo, todo o nada.
 * asignaciones: [{ codigo, metros }]
 * Rechaza si el trazo ya tiene cubierto lo que necesita (evita comprometer dos veces).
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
    if (!porRollo.size) return falla('Indica cuántos metros comprometer de cada rollo.');

    const necesarioCm = L.aCm(L.consumoTrazo(trazo));
    const cubiertoCm = L.aCm(L.cubiertoPorReservas(reservasTrazo, trazoId));
    const nuevoCm = [...porRollo.values()].reduce((s, x) => s + x, 0);
    if (cubiertoCm + nuevoCm > necesarioCm) {
      return falla(cubiertoCm >= necesarioCm
        ? 'Este trazo ya tiene comprometido todo el material que necesita.'
        : `Este trazo necesita ${L.formatoM((necesarioCm - cubiertoCm) / 100)} m más y estás intentando comprometer ${L.formatoM(nuevoCm / 100)} m.`);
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
    // 3) si todos los trazos del pedido quedaron cubiertos, el pedido pasa a «Material comprometido»
    if (pedido && ANTES_DE_COMPROMETER.includes(pedido.estado) && (await todosCubiertos(tx, pedido.id))) {
      await pedir(tx.objectStore('pedidos').put(conHistorial(pedido, 'material_reservado')));
    }
    return { ok: true, reservas: planes.length };
  });
}

export async function liberarReserva(reservaId, motivo) {
  return transaccion(['rollos', 'movimientos', 'reservas', 'pedidos', 'trazos'], 'readwrite', async (tx) => {
    const reserva = await pedir(tx.objectStore('reservas').get(reservaId));
    if (!reserva) return falla('El compromiso no existe.');
    const ctx = await contexto(tx, reserva.rolloId);
    const plan = L.planLiberar({ reserva, rollo: ctx?.rollo, motivo });
    if (!plan.ok) return plan;
    await pedir(tx.objectStore('reservas').put({ ...reserva, ...plan.reservaPatch }));
    for (const m of plan.movimientos) await pedir(tx.objectStore('movimientos').add(sinId(m)));
    // Si el pedido estaba «Material comprometido» y ya no está todo cubierto, regresa a «Trazo realizado».
    const pedido = reserva.pedidoId != null ? await pedir(tx.objectStore('pedidos').get(reserva.pedidoId)) : null;
    if (pedido && pedido.estado === 'material_reservado' && !(await todosCubiertos(tx, pedido.id))) {
      await pedir(tx.objectStore('pedidos').put(conHistorial(pedido, 'trazo_realizado')));
    }
    return plan;
  });
}

export async function registrarConsumo(reservaId, { reales, observaciones, confirmado }) {
  return transaccion(['rollos', 'movimientos', 'reservas'], 'readwrite', async (tx) => {
    const reserva = await pedir(tx.objectStore('reservas').get(reservaId));
    if (!reserva) return falla('El compromiso no existe.');
    const ctx = await contexto(tx, reserva.rolloId);
    if (!ctx) return falla('El rollo de este compromiso no existe.');
    const plan = L.planConsumo({ reserva, tot: ctx.tot, reales, observaciones, confirmado });
    if (!plan.ok) return plan;
    await pedir(tx.objectStore('reservas').put({ ...reserva, ...plan.reservaPatch }));
    for (const m of plan.movimientos) await pedir(tx.objectStore('movimientos').add(sinId(m)));
    return plan;
  });
}

// ---------- Muestras ----------

const CAMPOS_MUESTRA = ['nombre', 'modelo', 'patron', 'descripcion', 'fechaRegistro', 'observaciones', 'telaPrincipal', 'color', 'tono', 'forro', 'manga', 'cuello', 'obsConfeccion'];

function limpiarMuestra(d) {
  const o = {};
  for (const k of CAMPOS_MUESTRA) o[k] = String(d[k] ?? '').trim();
  o.fechaRegistro = o.fechaRegistro || L.hoyISO();
  o.accesorios = (d.accesorios || []).map((x) => String(x).trim()).filter(Boolean);
  o.materiales = (d.materiales || []).map((m) => ({ nombre: String(m.nombre || '').trim(), detalle: String(m.detalle || '').trim() })).filter((m) => m.nombre || m.detalle);
  return o;
}

/** fotosNuevas: [{ vista, original: Blob, trabajo: { blob, mini } }] — el original se guarda sin tocar. */
async function ponerFotosMuestra(tx, fotosNuevas) {
  const out = [];
  for (const f of fotosNuevas) {
    const originalId = await ponerFoto(tx, f.original, 'muestra-original', { nombreArchivo: f.original?.name || '' });
    const trabajoId = await ponerFoto(tx, f.trabajo, 'muestra');
    out.push({ clave: L.nuevoUid(6), vista: f.vista || 'extra', originalId, trabajoId, versiones: [], fecha: ahora() });
  }
  return out;
}

export async function guardarMuestra(datos, fotosNuevas = [], opciones = {}) {
  const limpio = limpiarMuestra(datos);
  if (!limpio.modelo && !limpio.patron) return falla('Escribe al menos el modelo o el patrón.');
  return transaccion(['muestras', 'fotos'], 'readwrite', async (tx) => {
    const s = tx.objectStore('muestras');
    const previo = datos.id ? await pedir(s.get(datos.id)) : null;
    if (datos.id && !previo) return falla('La muestra no existe.');
    const nuevas = await ponerFotosMuestra(tx, fotosNuevas);
    if (previo) {
      // una foto frontal o trasera nueva no borra la anterior: la anterior pasa a «adicional»
      const reemplaza = new Set(nuevas.map((f) => f.vista).filter((v) => v !== 'extra'));
      const viejas = (previo.fotos || []).map((f) => (reemplaza.has(f.vista) ? { ...f, vista: 'extra' } : f));
      await pedir(s.put({ ...previo, ...limpio, fotos: [...viejas, ...nuevas], actualizado: ahora() }));
      return { ok: true, id: previo.id };
    }
    const id = await pedir(s.add({ ...limpio, fotos: nuevas, composiciones: [], creado: ahora(), actualizado: ahora(), esDemo: !!opciones.esDemo }));
    return { ok: true, id };
  });
}

async function cambiarMuestra(id, fn) {
  return transaccion(['muestras', 'fotos', 'pedidos'], 'readwrite', async (tx) => {
    const s = tx.objectStore('muestras');
    const m = await pedir(s.get(id));
    if (!m) return falla('La muestra no existe.');
    const r = await fn(m, tx);
    if (r?.ok === false) return r;
    await pedir(s.put({ ...m, actualizado: ahora() }));
    return { ok: true, ...(r || {}) };
  });
}

/** Agrega una versión (mejorada o generada con IA) sin tocar el original ni las versiones anteriores. */
export const agregarVersion = (muestraId, claveFoto, { clase, foto, ajustes = null }) => cambiarMuestra(muestraId, async (m, tx) => {
  const f = m.fotos.find((x) => x.clave === claveFoto);
  if (!f) return falla('La fotografía no existe.');
  const fotoId = await ponerFoto(tx, foto, `muestra-${clase}`);
  f.versiones = [...(f.versiones || []), { clave: L.nuevoUid(6), clase, fotoId, ajustes, fecha: ahora() }];
  return { fotoId };
});

export const guardarComposicion = (muestraId, { foto, fuentes, esIA }) => cambiarMuestra(muestraId, async (m, tx) => {
  const fotoId = await ponerFoto(tx, foto, 'composicion');
  m.composiciones = [...(m.composiciones || []), { clave: L.nuevoUid(6), fotoId, fuentes, esIA: !!esIA, modelo: m.modelo, patron: m.patron, fecha: ahora() }];
  return { fotoId };
});

const quitarFotos = async (tx, ids) => { for (const i of ids.filter(Boolean)) { await pedir(tx.objectStore('fotos').delete(i)); olvidarUrlFoto(i); } };

export const eliminarVersion = (muestraId, claveFoto, claveVersion) => cambiarMuestra(muestraId, async (m, tx) => {
  const f = m.fotos.find((x) => x.clave === claveFoto);
  const v = f?.versiones.find((x) => x.clave === claveVersion);
  if (!v) return falla('La versión no existe.');
  await quitarFotos(tx, [v.fotoId]);
  f.versiones = f.versiones.filter((x) => x !== v);
  return null;
});

export const eliminarComposicion = (muestraId, clave) => cambiarMuestra(muestraId, async (m, tx) => {
  const c = (m.composiciones || []).find((x) => x.clave === clave);
  if (!c) return falla('La imagen no existe.');
  await quitarFotos(tx, [c.fotoId]);
  m.composiciones = m.composiciones.filter((x) => x !== c);
  return null;
});

export const eliminarFotoMuestra = (muestraId, claveFoto) => cambiarMuestra(muestraId, async (m, tx) => {
  const f = m.fotos.find((x) => x.clave === claveFoto);
  if (!f) return falla('La fotografía no existe.');
  await quitarFotos(tx, [f.originalId, f.trabajoId, ...(f.versiones || []).map((v) => v.fotoId)]);
  m.fotos = m.fotos.filter((x) => x !== f);
  return null;
});

const fotosDeMuestra = (m) => [...(m.fotos || []).flatMap((f) => [f.originalId, f.trabajoId, ...(f.versiones || []).map((v) => v.fotoId)]), ...(m.composiciones || []).map((c) => c.fotoId)];

export async function eliminarMuestra(id) {
  return transaccion(['muestras', 'fotos', 'pedidos'], 'readwrite', async (tx) => {
    const m = await pedir(tx.objectStore('muestras').get(id));
    if (!m) return falla('La muestra no existe.');
    await quitarFotos(tx, fotosDeMuestra(m));
    for (const p of await pedir(tx.objectStore('pedidos').getAll())) {
      if ((p.muestraIds || []).includes(id)) await pedir(tx.objectStore('pedidos').put({ ...p, muestraIds: p.muestraIds.filter((x) => x !== id) }));
    }
    await pedir(tx.objectStore('muestras').delete(id));
    return { ok: true };
  });
}

// ---------- Respaldo y restauración ----------

const ALMACENES = ['meta', ...L.TABLAS, 'fotos'];

/** Lee todo para respaldar. Las fotos se devuelven como Blob (respaldo.js las empaqueta). */
export async function leerParaRespaldo() {
  const db = await abrirDB();
  const tx = db.transaction(ALMACENES, 'readonly');
  const todo = await Promise.all(ALMACENES.map((n) => pedir(tx.objectStore(n).getAll())));
  const d = Object.fromEntries(ALMACENES.map((n, i) => [n, todo[i]]));
  return {
    datos: Object.fromEntries(L.TABLAS.map((t) => [t, d[t]])),
    meta: d.meta.filter((m) => m.clave !== 'copiaAntesDeV2'),
    fotos: d.fotos,
  };
}

/** La copia exacta de los datos justo antes de actualizar desde la versión anterior. */
export async function copiaAntesDeActualizar() {
  const db = await abrirDB();
  const tx = db.transaction(['meta', 'fotos'], 'readonly');
  const c = (await pedir(tx.objectStore('meta').get('copiaAntesDeV2')))?.valor;
  if (!c) return null;
  const meta = await pedir(tx.objectStore('meta').getAll());
  const usadas = new Set(c.datos.rollos.flatMap((r) => [r.fotoTelaId, r.fotoEtiquetaId]).filter(Boolean));
  const fotos = (await pedir(tx.objectStore('fotos').getAll())).filter((f) => usadas.has(f.id));
  return { fecha: c.fecha, datos: c.datos, meta: meta.filter((m) => ['config', 'contadorRollo', 'ultimoRespaldo'].includes(m.clave)), fotos };
}

export async function marcarRespaldoHecho() {
  return transaccion(['meta'], 'readwrite', async (tx) => { await ponerMeta(tx, 'ultimoRespaldo', ahora()); return { ok: true }; });
}

/**
 * Reemplaza los datos por el contenido del respaldo, en una sola transacción: o queda todo, o queda lo anterior.
 * fotos: [{ id, tipo, fecha, blob, mini? }]. Los contadores de folios y rollos nunca retroceden.
 */
export async function restaurarRespaldo(obj, fotos) {
  const v = L.validarRespaldo(obj);
  if (!v.ok) return falla(v.errores.join(' '));
  return transaccion(ALMACENES, 'readwrite', async (tx) => {
    const actuales = await pedir(tx.objectStore('pedidos').getAll());
    const contFolio = await leerMeta(tx, 'contadorFolio');
    const contRollo = (await leerMeta(tx, 'contadorRollo')) || 0;
    const copiaPrevia = await pedir(tx.objectStore('meta').get('copiaAntesDeV2'));
    const fotosActuales = await pedir(tx.objectStore('fotos').getAll());

    // Un respaldo «sin fotos» conserva las fotos del teléfono que sean exactamente las mismas.
    let aGuardar = fotos || [];
    if (obj.incluyeFotos === false && Array.isArray(obj.fotosIndice)) {
      const esperadas = new Map(obj.fotosIndice.map((f) => [f.id, f.fecha]));
      aGuardar = fotosActuales.filter((f) => esperadas.get(f.id) === f.fecha);
    } else if (obj.incluyeFotos === false) {
      // respaldo ligero de la versión anterior: solo las fotos de rollos que son el mismo rollo en este teléfono
      const aqui = new Map((await pedir(tx.objectStore('rollos').getAll())).map((r) => [r.codigo, r]));
      const mismas = new Set();
      for (const r of obj.datos.rollos) {
        const a = aqui.get(r.codigo);
        if (a && a.creado === r.creado) for (const k of ['fotoTelaId', 'fotoEtiquetaId']) if (a[k] && a[k] === r[k]) mismas.add(a[k]);
      }
      aGuardar = fotosActuales.filter((f) => mismas.has(f.id));
    }

    for (const n of ALMACENES) await pedir(tx.objectStore(n).clear());
    for (const t of L.TABLAS) {
      if (t === 'pedidos') continue;
      for (const reg of obj.datos[t] || []) await pedir(tx.objectStore(t).put(reg));
    }
    for (const m of obj.meta || []) if (m.clave !== 'informeActualizacion') await pedir(tx.objectStore('meta').put(m));
    if (copiaPrevia) await pedir(tx.objectStore('meta').put(copiaPrevia));

    // Pedidos: si vienen de la versión anterior se convierten; si ya existían aquí conservan su folio y su QR.
    const contadorDelRespaldo = (obj.meta || []).find((m) => m.clave === 'contadorFolio')?.valor;
    let pedidos = obj.datos.pedidos.map((p) => {
      if (p.folio && p.uid) return p;
      const igual = actuales.find((a) => a.id === p.id && a.creado === p.creado);
      const q = L.migrarPedido(p, igual?.uid);
      return igual?.folio ? { ...q, folio: igual.folio, numero: igual.folio } : q;
    });
    const base = L.unirContadores(contFolio, contadorDelRespaldo, L.contadoresDePedidos(pedidos), L.contadoresDePedidos(actuales));
    const asignados = L.asignarFolios(pedidos, base, new Date().getFullYear());
    for (const p of asignados.pedidos) await pedir(tx.objectStore('pedidos').put(p));
    await ponerMeta(tx, 'contadorFolio', asignados.contadores);
    const contRolloResp = (obj.meta || []).find((m) => m.clave === 'contadorRollo')?.valor || 0;
    await ponerMeta(tx, 'contadorRollo', Math.max(contRollo, contRolloResp));

    for (const f of aGuardar) await pedir(tx.objectStore('fotos').put(f));
    olvidarTodas();
    return { ok: true, conteos: v.conteos, integridad: v.integridad, fotos: aGuardar.length };
  });
}

export async function borrarTodo() {
  return transaccion(ALMACENES, 'readwrite', async (tx) => {
    // los contadores se conservan para que un folio o código ya usado no vuelva a salir
    const folio = await leerMeta(tx, 'contadorFolio'), rollo = await leerMeta(tx, 'contadorRollo');
    for (const n of ALMACENES) await pedir(tx.objectStore(n).clear());
    if (folio) await ponerMeta(tx, 'contadorFolio', folio);
    if (rollo) await ponerMeta(tx, 'contadorRollo', rollo);
    olvidarTodas();
    return { ok: true };
  });
}

/** Borra solo los registros marcados como datos de prueba. Se niega si algo real depende de ellos. */
export async function borrarDatosDemo() {
  const tablas = ['rollos', 'movimientos', 'reservas', 'pedidos', 'trazos', 'faltantes', 'entregas', 'muestras'];
  return transaccion([...tablas, 'fotos'], 'readwrite', async (tx) => {
    const g = (n) => pedir(tx.objectStore(n).getAll());
    const [rollos, movs, reservas, pedidos, trazos, faltantes, entregas, muestras] = await Promise.all(tablas.map(g));
    const demoRollos = new Set(rollos.filter((r) => r.esDemo).map((r) => r.codigo));
    if (movs.some((m) => !m.esDemo && demoRollos.has(m.rolloId)) || reservas.some((r) => !r.esDemo && demoRollos.has(r.rolloId))) {
      return falla('Hay movimientos o compromisos reales ligados a rollos de prueba; por seguridad no se borró nada.');
    }
    const borrar = async (n, lista, clave = 'id') => { for (const x of lista) if (x.esDemo) await pedir(tx.objectStore(n).delete(x[clave])); };
    await borrar('movimientos', movs); await borrar('reservas', reservas); await borrar('trazos', trazos);
    await borrar('faltantes', faltantes); await borrar('entregas', entregas); await borrar('pedidos', pedidos);
    await borrar('rollos', rollos, 'codigo');
    for (const m of muestras.filter((x) => x.esDemo)) await quitarFotos(tx, fotosDeMuestra(m));
    await borrar('muestras', muestras);
    const demoMuestras = new Set(muestras.filter((x) => x.esDemo).map((x) => x.id));
    for (const p of pedidos.filter((x) => !x.esDemo && (x.muestraIds || []).some((i) => demoMuestras.has(i)))) {
      await pedir(tx.objectStore('pedidos').put({ ...p, muestraIds: p.muestraIds.filter((i) => !demoMuestras.has(i)) }));
    }
    for (const p of pedidos.filter((x) => x.esDemo)) await quitarFotos(tx, [p.fotoHojaId]);
    return { ok: true, rollos: demoRollos.size };
  });
}

// ---------- Almacenamiento del navegador ----------

/** Cuántas fotos hay y cuánto ocupan (recorre una por una, sin cargarlas todas). */
export async function resumenFotos() {
  const db = await abrirDB();
  return new Promise((res, rej) => {
    let cantidad = 0, bytes = 0;
    const rq = db.transaction('fotos').objectStore('fotos').openCursor();
    rq.onerror = () => rej(rq.error);
    rq.onsuccess = () => {
      const c = rq.result;
      if (!c) return res({ cantidad, bytes });
      cantidad += 1; bytes += (c.value.blob?.size || 0) + (c.value.mini?.size || 0);
      return c.continue();
    };
  });
}

export async function estadoAlmacenamiento() {
  const out = { persistente: null, usado: null, cuota: null };
  try { if (navigator.storage?.persisted) out.persistente = await navigator.storage.persisted(); } catch { /* sin soporte */ }
  try { if (navigator.storage?.estimate) { const e = await navigator.storage.estimate(); out.usado = e.usage; out.cuota = e.quota; } } catch { /* sin soporte */ }
  return out;
}
export async function pedirPersistencia() {
  try { return navigator.storage?.persist ? await navigator.storage.persist() : false; } catch { return false; }
}
