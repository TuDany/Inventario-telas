// logica.js — Reglas del inventario.
// Sin DOM ni IndexedDB: es código puro y se puede probar con Node.
//
// IDEA CENTRAL (para que los metros nunca se descuenten dos veces):
//   Los metros de un rollo NO se guardan como un número editable.
//   Se calculan sumando el historial de movimientos:
//       físico     = suma de "deltaFisico"     de todos sus movimientos
//       reservado  = suma de "deltaReservado"  de todos sus movimientos
//       disponible = físico − reservado
//   Cada operación agrega movimientos nuevos; nunca se editan ni se borran.

export const VERSION_FORMATO = 1;

export const TIPOS_MATERIAL = {
  principal: 'Tela principal',
  forro: 'Forro',
  auxiliar: 'Material auxiliar',
};

export const ESTADOS_PEDIDO = [
  ['pendiente_revision', 'Pendiente de revisión'],
  ['pendiente_muestra', 'Pendiente de muestra'],
  ['pendiente_graduacion', 'Pendiente de graduación'],
  ['pendiente_material', 'Pendiente de material'],
  ['listo_trazo', 'Listo para trazo'],
  ['trazo_realizado', 'Trazo realizado'],
  ['material_reservado', 'Material reservado'],
  ['entregado_corte', 'Entregado a corte'],
  ['finalizado', 'Finalizado'],
];

export const APROBACIONES = [
  ['no_aplica', 'No aplica'],
  ['pendiente', 'Pendiente'],
  ['aprobada', 'Aprobada'],
  ['rechazada', 'Rechazada'],
];

export const PRIORIDADES = [
  ['alta', 'Alta'],
  ['normal', 'Normal'],
  ['baja', 'Baja'],
];

export const TIPOS_MOV = {
  entrada: 'Entrada de rollo',
  ubicacion: 'Cambio de ubicación',
  reserva: 'Reserva de metros',
  liberacion: 'Liberación de metros',
  consumo: 'Consumo de tela',
  devolucion: 'Devolución de material',
  ajuste: 'Ajuste de inventario',
  baja: 'Baja de rollo',
  entrega_corte: 'Entrega a corte',
};

export const ESTADOS_RESERVA = {
  activa: 'Reservada',
  entregada: 'Entregada a corte',
  consumida: 'Consumo registrado',
  liberada: 'Liberada',
};

// ---------- Números y textos ----------

/** Metros → centímetros enteros (evita errores de decimales al sumar). */
export const aCm = (m) => Math.round((Number(m) || 0) * 100);
export const deCm = (c) => c / 100;
export const redondear = (m) => Math.round((Number(m) || 0) * 100) / 100;

/** Lee un número escrito por una persona: acepta "6,48" y "6.48". Devuelve NaN si no es válido. */
export function leerNumero(texto) {
  if (typeof texto === 'number') return texto;
  const t = String(texto ?? '').trim().replace(',', '.');
  if (t === '' || !/^-?\d*\.?\d+$/.test(t)) return NaN;
  return Number(t);
}

export function normalizar(t) {
  return String(t ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatoM(m) {
  return redondear(m).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function hoyISO(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Días desde hoy hasta una fecha 'AAAA-MM-DD' (negativo = ya venció). null si no hay fecha. */
export function diasHasta(fecha, hoy = hoyISO()) {
  if (!fecha) return null;
  const [y, m, d] = fecha.split('-').map(Number);
  const [y0, m0, d0] = hoy.split('-').map(Number);
  const a = Date.UTC(y, m - 1, d);
  const b = Date.UTC(y0, m0 - 1, d0);
  return Math.round((a - b) / 86400000);
}

// ---------- Totales de rollos (derivados del historial) ----------

/** Devuelve Map(codigoRollo → {fCm, rCm}) sumando deltas en centímetros enteros. */
export function indexarTotales(movimientos) {
  const mapa = new Map();
  for (const mv of movimientos) {
    let t = mapa.get(mv.rolloId);
    if (!t) { t = { fCm: 0, rCm: 0 }; mapa.set(mv.rolloId, t); }
    t.fCm += aCm(mv.deltaFisico);
    t.rCm += aCm(mv.deltaReservado);
  }
  return mapa;
}

export function totalesDe(mapa, codigo) {
  const t = mapa.get(codigo) || { fCm: 0, rCm: 0 };
  return {
    fisicoCm: t.fCm,
    reservadoCm: t.rCm,
    disponibleCm: t.fCm - t.rCm,
    fisico: t.fCm / 100,
    reservado: t.rCm / 100,
    disponible: (t.fCm - t.rCm) / 100,
  };
}

// ---------- Planes de operación ----------
// Cada función valida y devuelve qué movimientos agregar. NO escribe nada.
// La capa de datos las ejecuta dentro de una transacción, leyendo el estado más reciente.

function mov(tipo, rolloId, o = {}) {
  return {
    tipo,
    rolloId,
    fecha: o.fecha || new Date().toISOString(),
    metros: redondear(Math.abs(o.metros ?? 0)),
    deltaFisico: redondear(o.dF || 0),
    deltaReservado: redondear(o.dR || 0),
    pedidoId: o.pedidoId ?? null,
    trazoId: o.trazoId ?? null,
    reservaId: o.reservaId ?? null,
    motivo: o.motivo || '',
    observaciones: o.observaciones || '',
    ubicacionAnterior: o.ubicacionAnterior ?? null,
    ubicacionNueva: o.ubicacionNueva ?? null,
    esDemo: !!o.esDemo,
  };
}

const err = (error) => ({ ok: false, error });
const pide = (avisos) => ({ ok: false, requiereConfirmacion: true, avisos });

export function planEntrada(rollo, o = {}) {
  if (!(rollo.metrosIniciales > 0)) return err('Los metros iniciales deben ser mayores que cero.');
  return {
    ok: true,
    movimientos: [mov('entrada', rollo.codigo, {
      metros: rollo.metrosIniciales, dF: rollo.metrosIniciales,
      motivo: 'Recepción de rollo nuevo', ubicacionNueva: rollo.ubicacion || null,
      fecha: o.fecha, esDemo: rollo.esDemo,
    })],
  };
}

export function planUbicacion({ rollo, nueva, observaciones, fecha }) {
  if (rollo.estado !== 'activo') return err('El rollo está dado de baja.');
  const n = String(nueva || '').trim();
  if (!n) return err('Elige o escribe la nueva ubicación.');
  if (normalizar(n) === normalizar(rollo.ubicacion)) return err('El rollo ya está en esa ubicación.');
  return {
    ok: true,
    rolloPatch: { ubicacion: n },
    movimientos: [mov('ubicacion', rollo.codigo, {
      motivo: 'Cambio de ubicación', observaciones, fecha,
      ubicacionAnterior: rollo.ubicacion || null, ubicacionNueva: n, esDemo: rollo.esDemo,
    })],
  };
}

export function planReserva({ rollo, tot, metros, pedidoId, trazoId, observaciones, fecha }) {
  if (rollo.estado !== 'activo') return err(`El rollo ${rollo.codigo} está dado de baja.`);
  const m = Number(metros);
  if (!(m > 0)) return err('Los metros a reservar deben ser mayores que cero.');
  if (aCm(m) > tot.disponibleCm) {
    return err(`El rollo ${rollo.codigo} solo tiene ${formatoM(tot.disponible)} m disponibles; no se pueden reservar ${formatoM(m)} m.`);
  }
  return {
    ok: true,
    reserva: { rolloId: rollo.codigo, pedidoId: pedidoId ?? null, trazoId: trazoId ?? null, metros: redondear(m), estado: 'activa', fecha: fecha || new Date().toISOString(), esDemo: !!rollo.esDemo },
    movimientos: [mov('reserva', rollo.codigo, { metros: m, dR: m, pedidoId, trazoId, motivo: 'Reserva para pedido', observaciones, fecha, esDemo: rollo.esDemo })],
  };
}

export function planLiberar({ reserva, rollo, motivo, fecha }) {
  if (reserva.estado !== 'activa') return err(`Esta reserva ya está en estado «${ESTADOS_RESERVA[reserva.estado] || reserva.estado}»; no se puede liberar.`);
  return {
    ok: true,
    reservaPatch: { estado: 'liberada', fechaLiberacion: fecha || new Date().toISOString() },
    movimientos: [mov('liberacion', reserva.rolloId, {
      metros: reserva.metros, dR: -reserva.metros, pedidoId: reserva.pedidoId, trazoId: reserva.trazoId, reservaId: reserva.id,
      motivo: motivo || 'Reserva liberada', fecha, esDemo: reserva.esDemo,
    })],
  };
}

export function planEntregaCorte({ reserva, fecha }) {
  if (reserva.estado !== 'activa') return err('Solo se pueden entregar a corte reservas en estado «Reservada».');
  return {
    ok: true,
    reservaPatch: { estado: 'entregada', fechaEntrega: fecha || new Date().toISOString() },
    movimientos: [mov('entrega_corte', reserva.rolloId, {
      metros: reserva.metros, pedidoId: reserva.pedidoId, trazoId: reserva.trazoId, reservaId: reserva.id,
      motivo: 'Entregado a corte', fecha, esDemo: reserva.esDemo,
    })],
  };
}

/**
 * Registra el consumo REAL de una reserva.
 *  - descuenta del físico lo realmente usado,
 *  - cierra la reserva completa (la diferencia se libera),
 *  - solo se puede hacer una vez por reserva.
 */
export function planConsumo({ reserva, tot, reales, observaciones, confirmado, fecha }) {
  if (reserva.estado !== 'activa' && reserva.estado !== 'entregada') {
    return err(`Esta reserva ya está en estado «${ESTADOS_RESERVA[reserva.estado] || reserva.estado}»; el consumo no se puede registrar otra vez.`);
  }
  const real = Number(reales);
  if (!(real >= 0) || !Number.isFinite(real)) return err('Escribe los metros realmente utilizados (puede ser 0).');
  const realCm = aCm(real);
  const resCm = aCm(reserva.metros);
  if (realCm > tot.fisicoCm) {
    return err(`No se pueden consumir ${formatoM(real)} m: el rollo solo tiene ${formatoM(tot.fisico)} m físicos.`);
  }
  const avisos = [];
  if (realCm > resCm) avisos.push(`Se usaron ${formatoM(deCm(realCm - resCm))} m más de los reservados.`);
  const otrosReservadosCm = tot.reservadoCm - resCm;
  if (tot.fisicoCm - realCm < otrosReservadosCm) {
    avisos.push('Después de este consumo, las otras reservas del rollo ya no alcanzarán con lo que queda físicamente.');
  }
  if (avisos.length && !confirmado) return pide(avisos);

  const consumidoContraReservaCm = Math.min(realCm, resCm);
  const movimientos = [];
  const base = { pedidoId: reserva.pedidoId, trazoId: reserva.trazoId, reservaId: reserva.id, fecha, esDemo: reserva.esDemo };
  movimientos.push(mov('consumo', reserva.rolloId, {
    ...base, metros: real, dF: -real, dR: -deCm(consumidoContraReservaCm),
    motivo: 'Consumo real de pedido', observaciones,
  }));
  if (realCm < resCm) {
    movimientos.push(mov('liberacion', reserva.rolloId, {
      ...base, metros: deCm(resCm - realCm), dR: -deCm(resCm - realCm),
      motivo: 'Sobrante de la reserva liberado',
    }));
  }
  return {
    ok: true,
    avisos,
    reservaPatch: { estado: 'consumida', metrosReales: redondear(real), fechaConsumo: fecha || new Date().toISOString() },
    movimientos,
  };
}

/** Consumo sin pedido ni reserva (uso directo). Solo puede tomar metros disponibles. */
export function planConsumoDirecto({ rollo, tot, metros, motivo, observaciones, fecha }) {
  if (rollo.estado !== 'activo') return err('El rollo está dado de baja.');
  const m = Number(metros);
  if (!(m > 0)) return err('Los metros deben ser mayores que cero.');
  if (aCm(m) > tot.disponibleCm) return err(`Solo hay ${formatoM(tot.disponible)} m disponibles (sin contar reservas).`);
  return {
    ok: true,
    movimientos: [mov('consumo', rollo.codigo, { metros: m, dF: -m, motivo: motivo || 'Consumo directo (sin pedido)', observaciones, fecha, esDemo: rollo.esDemo })],
  };
}

export function planDevolucion({ rollo, tot, metros, motivo, observaciones, confirmado, fecha }) {
  if (rollo.estado !== 'activo') return err('El rollo está dado de baja.');
  const m = Number(metros);
  if (!(m > 0)) return err('Los metros devueltos deben ser mayores que cero.');
  if (aCm(rollo.metrosIniciales) > 0 && tot.fisicoCm + aCm(m) > aCm(rollo.metrosIniciales) && !confirmado) {
    return pide([`Con esta devolución el rollo tendría ${formatoM(tot.fisico + m)} m, más de los ${formatoM(rollo.metrosIniciales)} m con que entró.`]);
  }
  return {
    ok: true,
    movimientos: [mov('devolucion', rollo.codigo, { metros: m, dF: m, motivo: motivo || 'Devolución de material', observaciones, fecha, esDemo: rollo.esDemo })],
  };
}

export function planAjuste({ rollo, tot, contado, motivo, observaciones, confirmado, fecha }) {
  if (rollo.estado !== 'activo') return err('El rollo está dado de baja.');
  const c = Number(contado);
  if (!(c >= 0) || !Number.isFinite(c)) return err('Escribe los metros que realmente hay en el rollo.');
  if (!String(motivo || '').trim()) return err('Escribe el motivo del ajuste.');
  const deltaCm = aCm(c) - tot.fisicoCm;
  if (deltaCm === 0) return err('El conteo coincide con el físico actual; no hay nada que ajustar.');
  if (aCm(c) < tot.reservadoCm && !confirmado) {
    return pide([`Quedarían ${formatoM(c)} m físicos y hay ${formatoM(tot.reservado)} m reservados: el rollo quedaría sobre-reservado por ${formatoM(deCm(tot.reservadoCm - aCm(c)))} m.`]);
  }
  return {
    ok: true,
    movimientos: [mov('ajuste', rollo.codigo, { metros: deCm(Math.abs(deltaCm)), dF: deCm(deltaCm), motivo, observaciones, fecha, esDemo: rollo.esDemo })],
  };
}

export function planBaja({ rollo, tot, motivo, fecha }) {
  if (rollo.estado !== 'activo') return err('El rollo ya está dado de baja.');
  if (tot.reservadoCm > 0) {
    return err(`El rollo tiene ${formatoM(tot.reservado)} m reservados. Libera esas reservas o registra su consumo antes de darlo de baja.`);
  }
  if (!String(motivo || '').trim()) return err('Escribe el motivo de la baja.');
  return {
    ok: true,
    rolloPatch: { estado: 'baja', fechaBaja: fecha || new Date().toISOString(), motivoBaja: motivo },
    movimientos: [mov('baja', rollo.codigo, { metros: tot.fisico, dF: -tot.fisico, motivo, fecha, esDemo: rollo.esDemo })],
  };
}

// ---------- Trazos ----------

/** Largo del trazo × número de tendidos = consumo estimado (en metros). */
export function consumoTrazo({ largoM, tendidos }) {
  const l = aCm(largoM);
  const t = Math.round(Number(tendidos) || 0);
  return deCm(l * t);
}

export function piezasTotales(tallas) {
  return (tallas || []).reduce((s, t) => s + (Number(t.piezas) || 0), 0);
}

export function validarTrazo(t) {
  const e = [];
  if (!(Number(t.anchoM) > 0)) e.push('Escribe el ancho del trazo (en metros).');
  if (!(Number(t.largoM) > 0)) e.push('Escribe el largo del trazo (en metros).');
  const n = Number(t.tendidos);
  if (!(n >= 1) || !Number.isInteger(n)) e.push('El número de tendidos debe ser un entero de 1 o más.');
  if (!String(t.telaNombre || '').trim()) e.push('Indica la tela o forro utilizado.');
  return e;
}

/** Suma lo que está comprometido para un trazo (reservas no liberadas). */
export function cubiertoPorReservas(reservas, trazoId) {
  let c = 0;
  for (const r of reservas) {
    if (r.trazoId === trazoId && r.estado !== 'liberada') c += aCm(r.metros);
  }
  return c / 100;
}

/** Pedido: consumo estimado total, separado por material. */
export function consumoPedido(trazos) {
  const out = { principal: 0, forro: 0, auxiliar: 0 };
  for (const t of trazos) {
    out[t.material || 'principal'] += aCm(consumoTrazo(t));
  }
  return { principal: out.principal / 100, forro: out.forro / 100, auxiliar: out.auxiliar / 100 };
}

/** Compara tallas pedidas contra las cubiertas por los trazos. */
export function coberturaTallas(tallasPedido, trazos, material = 'principal') {
  const cubierto = new Map();
  for (const t of trazos) {
    if ((t.material || 'principal') !== material) continue;
    for (const x of t.tallas || []) {
      const k = normalizar(x.talla);
      cubierto.set(k, (cubierto.get(k) || 0) + (Number(x.piezas) || 0));
    }
  }
  return (tallasPedido || []).map((x) => {
    const c = cubierto.get(normalizar(x.talla)) || 0;
    return { talla: x.talla, pedidas: Number(x.piezas) || 0, trazadas: c, falta: Math.max(0, (Number(x.piezas) || 0) - c) };
  });
}

// ---------- Validación de materiales ----------

/**
 * Busca los rollos que sirven para un requisito y explica por qué descarta los demás.
 *   requisito: { tipo, nombre, color, tono }   (tono vacío = el pedido no lo especifica)
 *   anchoTrazoCm, metrosNecesarios: opcionales
 * Nunca asume que mismo color = mismo tono.
 */
export function evaluarMateriales({ rollos, mapaTot, requisito, anchoTrazoCm = 0, metrosNecesarios = 0 }) {
  const tipo = requisito.tipo || 'principal';
  const nom = normalizar(requisito.nombre);
  const col = normalizar(requisito.color);
  const ton = normalizar(requisito.tono);
  const compatibles = [];
  const descartados = [];

  const delMismoNombre = rollos.filter((r) => r.estado === 'activo' && (r.tipoMaterial || 'principal') === tipo && normalizar(r.nombre) === nom);

  for (const r of delMismoNombre) {
    const tot = totalesDe(mapaTot, r.codigo);
    const motivos = [];
    if (col && normalizar(r.color) !== col) motivos.push(`Color distinto (${r.color || 'sin color'})`);
    if (ton) {
      if (!normalizar(r.tono)) motivos.push('El rollo no tiene tono registrado');
      else if (normalizar(r.tono) !== ton) motivos.push(`Tono distinto (${r.tono})`);
    }
    if (anchoTrazoCm > 0 && !(Number(r.anchoCm) >= anchoTrazoCm)) {
      motivos.push(`Ancho insuficiente (${Number(r.anchoCm) || '?'} cm; el trazo pide ${redondear(anchoTrazoCm)} cm)`);
    }
    if (tot.disponibleCm <= 0) motivos.push('Sin metros disponibles');
    (motivos.length ? descartados : compatibles).push(motivos.length ? { rollo: r, tot, motivos } : { rollo: r, tot });
  }

  compatibles.sort((a, b) => b.tot.disponibleCm - a.tot.disponibleCm);

  const tonos = new Set(compatibles.map((c) => normalizar(c.rollo.tono)));
  const totalDispCm = compatibles.reduce((s, c) => s + c.tot.disponibleCm, 0);
  const necesarioCm = aCm(metrosNecesarios);

  // Lista de verificación acumulativa: cada paso se evalúa sobre los rollos que pasaron el anterior.
  const cumpleCT = (r) => (!col || normalizar(r.color) === col) && (!ton || normalizar(r.tono) === ton);
  const cumpleAncho = (r) => !(anchoTrazoCm > 0) || Number(r.anchoCm) >= anchoTrazoCm;
  const checks = {
    existe: delMismoNombre.length > 0,
    colorTono: delMismoNombre.some(cumpleCT),
    ancho: delMismoNombre.some((r) => cumpleCT(r) && cumpleAncho(r)),
    metros: compatibles.length > 0 && (necesarioCm <= 0 || totalDispCm >= necesarioCm),
  };
  const mensajes = [];
  let estado = 'ok';

  if (!nom) {
    estado = 'sin_requisito';
    mensajes.push('El pedido no indica qué tela se necesita.');
  } else if (delMismoNombre.length === 0) {
    estado = 'sin_material';
    mensajes.push(`No hay rollos activos de «${requisito.nombre}» registrados.`);
  } else if (compatibles.length === 0) {
    estado = 'sin_material';
    mensajes.push('Hay rollos de esa tela, pero ninguno cumple color, tono, ancho y metros.');
  } else if (necesarioCm > 0 && totalDispCm < necesarioCm) {
    estado = 'insuficiente';
    mensajes.push(`Faltan ${formatoM(deCm(necesarioCm - totalDispCm))} m: hay ${formatoM(deCm(totalDispCm))} m disponibles y se necesitan ${formatoM(metrosNecesarios)} m.`);
  }
  if (compatibles.length > 1 && tonos.size > 1) {
    mensajes.push(ton
      ? 'Aviso: los rollos compatibles tienen tonos distintos entre sí. Revisa antes de mezclarlos.'
      : 'Aviso: el pedido no especifica tono y los rollos tienen tonos distintos. No los mezcles sin confirmarlo con el supervisor.');
  }
  if (estado === 'ok' && necesarioCm > 0 && compatibles.length > 1 && !compatibles.some((c) => c.tot.disponibleCm >= necesarioCm)) {
    mensajes.push('Ningún rollo alcanza por sí solo; habrá que combinar varios.');
  }
  return { estado, checks, compatibles, descartados, tonos: [...tonos], totalDisponibleCm: totalDispCm, necesarioCm, mensajes };
}

/** Reparte los metros necesarios entre los rollos elegidos, en el orden dado. Devuelve cm por rollo. */
export function sugerirAsignacion(seleccion, necesarioCm) {
  let resto = necesarioCm;
  const out = [];
  for (const s of seleccion) {
    const toma = Math.max(0, Math.min(s.disponibleCm, resto));
    out.push({ codigo: s.codigo, cm: toma });
    resto -= toma;
  }
  return { asignacion: out, faltanteCm: Math.max(0, resto) };
}

// ---------- Pedidos ----------

const ORDEN_PRIORIDAD = { alta: 0, normal: 1, baja: 2 };

export function ordenarPedidos(pedidos, modo = 'fecha') {
  const f = (p) => p.fechaEntrega || '9999-12-31';
  const pr = (p) => ORDEN_PRIORIDAD[p.prioridad] ?? 1;
  const copia = [...pedidos];
  copia.sort(modo === 'prioridad'
    ? (a, b) => pr(a) - pr(b) || f(a).localeCompare(f(b))
    : (a, b) => f(a).localeCompare(f(b)) || pr(a) - pr(b));
  return copia;
}

export function resumenInicio({ rollos, mapaTot, pedidos, umbralPocoM = 5, diasAlerta = 3, hoy = hoyISO() }) {
  const activos = rollos.filter((r) => r.estado === 'activo');
  let fCm = 0, rCm = 0;
  const pocos = [];
  for (const r of activos) {
    const t = totalesDe(mapaTot, r.codigo);
    fCm += t.fisicoCm; rCm += t.reservadoCm;
    if (t.disponibleCm <= aCm(umbralPocoM)) pocos.push({ rollo: r, tot: t });
  }
  pocos.sort((a, b) => a.tot.disponibleCm - b.tot.disponibleCm);
  const pend = pedidos.filter((p) => p.estado !== 'finalizado');
  const proximos = [];
  const vencidos = [];
  for (const p of pend) {
    const d = diasHasta(p.fechaEntrega, hoy);
    if (d === null) continue;
    if (d < 0) vencidos.push(p);
    else if (d <= diasAlerta) proximos.push(p);
  }
  return {
    totalRollos: activos.length,
    fisico: fCm / 100,
    reservado: rCm / 100,
    disponible: (fCm - rCm) / 100,
    pocos,
    pendientes: pend,
    proximos,
    vencidos,
    detenidos: pend.filter((p) => p.estado === 'pendiente_material'),
  };
}

// ---------- Verificador de integridad ----------

/**
 * Revisa que el historial y las reservas cuenten la misma historia.
 * Devuelve [{nivel:'error'|'aviso', mensaje}]. Lista vacía = todo coherente.
 */
export function verificarIntegridad({ rollos, movimientos, reservas }) {
  const problemas = [];
  const codigos = new Set(rollos.map((r) => r.codigo));
  const E = (mensaje) => problemas.push({ nivel: 'error', mensaje });
  const A = (mensaje) => problemas.push({ nivel: 'aviso', mensaje });

  for (const m of movimientos) {
    if (!codigos.has(m.rolloId)) E(`El movimiento #${m.id} apunta al rollo ${m.rolloId}, que no existe.`);
  }

  const mapa = indexarTotales(movimientos);
  const entradas = new Map();
  for (const m of movimientos) if (m.tipo === 'entrada') entradas.set(m.rolloId, (entradas.get(m.rolloId) || 0) + 1);

  const vivasPorRollo = new Map();
  for (const rs of reservas) {
    if (rs.estado === 'activa' || rs.estado === 'entregada') {
      vivasPorRollo.set(rs.rolloId, (vivasPorRollo.get(rs.rolloId) || 0) + aCm(rs.metros));
    }
  }

  for (const r of rollos) {
    const t = totalesDe(mapa, r.codigo);
    if ((entradas.get(r.codigo) || 0) !== 1) E(`El rollo ${r.codigo} debería tener exactamente 1 entrada y tiene ${entradas.get(r.codigo) || 0}.`);
    if (t.fisicoCm < 0) E(`El rollo ${r.codigo} tiene físico negativo (${formatoM(t.fisico)} m).`);
    if (t.reservadoCm < 0) E(`El rollo ${r.codigo} tiene reservado negativo (${formatoM(t.reservado)} m).`);
    if (t.disponibleCm < 0 && t.fisicoCm >= 0 && t.reservadoCm >= 0) A(`El rollo ${r.codigo} está sobre-reservado: faltan ${formatoM(-t.disponible)} m.`);
    const vivas = vivasPorRollo.get(r.codigo) || 0;
    if (vivas !== t.reservadoCm) E(`El rollo ${r.codigo}: el historial dice ${formatoM(t.reservado)} m reservados pero sus reservas vigentes suman ${formatoM(vivas / 100)} m.`);
    if (r.estado === 'baja' && t.fisicoCm !== 0) A(`El rollo ${r.codigo} está dado de baja pero aún cuenta ${formatoM(t.fisico)} m físicos.`);
  }

  const porReserva = new Map();
  for (const m of movimientos) {
    if (m.reservaId == null) continue;
    let x = porReserva.get(m.reservaId);
    if (!x) { x = { dFcm: 0, dRcm: 0 }; porReserva.set(m.reservaId, x); }
    x.dFcm += aCm(m.deltaFisico);
    x.dRcm += aCm(m.deltaReservado);
  }
  for (const rs of reservas) {
    const x = porReserva.get(rs.id) || { dFcm: 0, dRcm: 0 };
    const vivo = rs.estado === 'activa' || rs.estado === 'entregada';
    const esperadoR = vivo ? aCm(rs.metros) : 0;
    const esperadoF = rs.estado === 'consumida' ? -aCm(rs.metrosReales) : 0;
    if (x.dRcm !== esperadoR) E(`La reserva #${rs.id} (${rs.rolloId}) está «${ESTADOS_RESERVA[rs.estado]}» pero sus movimientos reservan ${formatoM(x.dRcm / 100)} m en lugar de ${formatoM(esperadoR / 100)} m.`);
    if (x.dFcm !== esperadoF) E(`La reserva #${rs.id} (${rs.rolloId}) descontó ${formatoM(-x.dFcm / 100)} m del físico en lugar de ${formatoM(-esperadoF / 100)} m.`);
  }
  return problemas;
}

// ---------- Respaldo ----------

export const TABLAS = ['rollos', 'movimientos', 'reservas', 'pedidos', 'trazos', 'ubicaciones'];

export function validarRespaldo(obj) {
  const errores = [];
  if (!obj || typeof obj !== 'object') return { ok: false, errores: ['El archivo no es un respaldo válido.'] };
  if (obj.app !== 'inventario-textil') errores.push('Este archivo no es un respaldo de esta aplicación.');
  if (typeof obj.formato !== 'number') errores.push('Al respaldo le falta la versión de formato.');
  else if (obj.formato > VERSION_FORMATO) errores.push('El respaldo viene de una versión más nueva de la aplicación. Actualiza la aplicación antes de restaurar.');
  if (!obj.datos || typeof obj.datos !== 'object') errores.push('El respaldo no contiene datos.');
  else for (const t of TABLAS) if (!Array.isArray(obj.datos[t])) errores.push(`Falta la tabla «${t}» en el respaldo.`);
  if (errores.length) return { ok: false, errores };
  const conteos = Object.fromEntries(TABLAS.map((t) => [t, obj.datos[t].length]));
  conteos.fotos = Array.isArray(obj.fotos) ? obj.fotos.length : 0;
  const integ = verificarIntegridad({ rollos: obj.datos.rollos, movimientos: obj.datos.movimientos, reservas: obj.datos.reservas });
  return { ok: true, errores: [], conteos, integridad: integ };
}
