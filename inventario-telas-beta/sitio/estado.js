// estado.js — Copia en memoria de los datos, recargada después de cada operación.
// La verdad siempre está en IndexedDB; esto solo evita leerla en cada línea de la interfaz.

import * as D from './db.js';
import * as L from './logica.js';

export const E = {
  cargado: false, rollos: [], movimientos: [], reservas: [], pedidos: [], trazos: [], ubicaciones: [],
  config: {}, ultimoRespaldo: null, mapaTot: new Map(),
};

export async function recargar() {
  Object.assign(E, await D.cargarTodo(), { cargado: true });
  return E;
}

const igual = (a, b) => L.normalizar(a) === L.normalizar(b);
export const rolloPorCodigo = (c) => E.rollos.find((r) => igual(r.codigo, c));
export const pedidoPorId = (id) => E.pedidos.find((p) => p.id === Number(id));
export const trazoPorId = (id) => E.trazos.find((t) => t.id === Number(id));
export const totales = (codigo) => L.totalesDe(E.mapaTot, codigo);
export const trazosDe = (pedidoId) => E.trazos.filter((t) => t.pedidoId === pedidoId);
export const reservasDePedido = (pedidoId) => E.reservas.filter((r) => r.pedidoId === pedidoId);
export const reservasDeTrazo = (trazoId) => E.reservas.filter((r) => r.trazoId === trazoId);
export const reservasDeRollo = (codigo) => E.reservas.filter((r) => r.rolloId === codigo);
export const numeroPedido = (id) => pedidoPorId(id)?.numero ?? '';
export const ubicacionesActivas = () => E.ubicaciones.filter((u) => u.activa !== false).map((u) => u.nombre).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
export const valoresUnicos = (campo, lista = E.rollos) => [...new Set(lista.map((x) => x[campo]).filter(Boolean))];
