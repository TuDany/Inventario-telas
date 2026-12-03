// Pruebas de la lógica de inventario. Ejecutar:  node --test pruebas/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../sitio/logica.js';

// Mini almacén en memoria que aplica los planes igual que lo hace la base de datos.
class Almacen {
  constructor() { this.rollos = []; this.movs = []; this.reservas = []; this.sigMov = 1; this.sigRes = 1; }
  _add(mvs, reservaId) {
    for (const m of mvs) { this.movs.push({ ...m, id: this.sigMov++, reservaId: m.reservaId ?? reservaId ?? null }); }
  }
  rollo(codigo) { return this.rollos.find((r) => r.codigo === codigo); }
  tot(codigo) { return L.totalesDe(L.indexarTotales(this.movs), codigo); }
  nuevoRollo(o) {
    const r = { codigo: o.codigo, nombre: 'Tela X', color: 'Negro', tono: '', anchoCm: 150, tipoMaterial: 'principal', estado: 'activo', metrosIniciales: 50, ubicacion: 'Rack A', ...o };
    this.rollos.push(r);
    this._add(L.planEntrada(r).movimientos);
    return r;
  }
  reservar(codigo, metros, extra = {}) {
    const p = L.planReserva({ rollo: this.rollo(codigo), tot: this.tot(codigo), metros, pedidoId: 1, trazoId: 1, ...extra });
    if (!p.ok) return p;
    const rs = { ...p.reserva, id: this.sigRes++ };
    this.reservas.push(rs);
    this._add(p.movimientos, rs.id);
    return { ...p, reserva: rs };
  }
  _apply(p, rs) {
    if (!p.ok) return p;
    if (rs && p.reservaPatch) Object.assign(rs, p.reservaPatch);
    this._add(p.movimientos);
    return p;
  }
  liberar(id) { const rs = this.reservas.find((r) => r.id === id); return this._apply(L.planLiberar({ reserva: rs, rollo: this.rollo(rs.rolloId) }), rs); }
  entregar(id) { const rs = this.reservas.find((r) => r.id === id); return this._apply(L.planEntregaCorte({ reserva: rs }), rs); }
  consumir(id, reales, confirmado = false) {
    const rs = this.reservas.find((r) => r.id === id);
    return this._apply(L.planConsumo({ reserva: rs, tot: this.tot(rs.rolloId), reales, confirmado }), rs);
  }
  integridad() { return L.verificarIntegridad({ rollos: this.rollos, movimientos: this.movs, reservas: this.reservas }); }
}

test('Ejemplo del pedido: 50 m físicos, reservar 19.44, consumir 18.90', () => {
  const a = new Almacen();
  a.nuevoRollo({ codigo: 'R1' });
  let t = a.tot('R1');
  assert.equal(t.fisico, 50); assert.equal(t.reservado, 0); assert.equal(t.disponible, 50);

  const r = a.reservar('R1', 19.44);
  assert.ok(r.ok);
  t = a.tot('R1');
  assert.equal(t.fisico, 50, 'reservar NO baja el físico');
  assert.equal(t.reservado, 19.44);
  assert.equal(t.disponible, 30.56);

  a.entregar(1);
  t = a.tot('R1');
  assert.equal(t.fisico, 50, 'entregar a corte no cambia metros');
  assert.equal(t.reservado, 19.44);

  const c = a.consumir(1, 18.9);
  assert.ok(c.ok);
  t = a.tot('R1');
  assert.equal(t.fisico, 31.1);
  assert.equal(t.reservado, 0);
  assert.equal(t.disponible, 31.1);
  assert.deepEqual(a.integridad(), []);
});

test('No se puede registrar el consumo dos veces ni liberar una reserva consumida', () => {
  const a = new Almacen();
  a.nuevoRollo({ codigo: 'R1' });
  a.reservar('R1', 10);
  assert.ok(a.consumir(1, 10).ok);
  const otra = a.consumir(1, 10);
  assert.equal(otra.ok, false);
  assert.match(otra.error, /no se puede registrar otra vez/);
  assert.equal(a.liberar(1).ok, false);
  assert.equal(a.tot('R1').fisico, 40, 'el físico quedó descontado una sola vez');
  assert.deepEqual(a.integridad(), []);
});

test('No se puede reservar más de lo disponible ni reservar dos veces los mismos metros', () => {
  const a = new Almacen();
  a.nuevoRollo({ codigo: 'R1', metrosIniciales: 30 });
  assert.ok(a.reservar('R1', 20).ok);
  const r2 = a.reservar('R1', 20);
  assert.equal(r2.ok, false);
  assert.match(r2.error, /10\.00 m disponibles/);
  assert.ok(a.reservar('R1', 10).ok);
  assert.equal(a.tot('R1').disponible, 0);
  assert.equal(a.reservar('R1', 0.01).ok, false);
});

test('Liberar una reserva activa devuelve los metros a disponible sin tocar el físico', () => {
  const a = new Almacen();
  a.nuevoRollo({ codigo: 'R1' });
  a.reservar('R1', 12.5);
  assert.ok(a.liberar(1).ok);
  const t = a.tot('R1');
  assert.equal(t.fisico, 50); assert.equal(t.reservado, 0); assert.equal(t.disponible, 50);
  assert.equal(a.liberar(1).ok, false, 'no se libera dos veces');
  assert.deepEqual(a.integridad(), []);
});

test('Consumo real mayor que lo reservado pide confirmación y no deja negativos', () => {
  const a = new Almacen();
  a.nuevoRollo({ codigo: 'R1', metrosIniciales: 20 });
  a.reservar('R1', 10);
  const sinConfirmar = a.consumir(1, 12);
  assert.equal(sinConfirmar.ok, false);
  assert.ok(sinConfirmar.requiereConfirmacion);
  assert.equal(a.tot('R1').fisico, 20, 'sin confirmar no se movió nada');
  assert.ok(a.consumir(1, 12, true).ok);
  const t = a.tot('R1');
  assert.equal(t.fisico, 8); assert.equal(t.reservado, 0);
  assert.deepEqual(a.integridad(), []);
  // más que el físico: se bloquea
  const b = new Almacen();
  b.nuevoRollo({ codigo: 'R2', metrosIniciales: 5 });
  b.reservar('R2', 5);
  const x = b.consumir(1, 6, true);
  assert.equal(x.ok, false);
  assert.match(x.error, /solo tiene 5\.00 m físicos/);
});

test('Consumo real de 0 m libera toda la reserva', () => {
  const a = new Almacen();
  a.nuevoRollo({ codigo: 'R1' });
  a.reservar('R1', 8);
  assert.ok(a.consumir(1, 0).ok);
  const t = a.tot('R1');
  assert.equal(t.fisico, 50); assert.equal(t.reservado, 0);
  assert.deepEqual(a.integridad(), []);
});

test('Ajuste, devolución, ubicación y baja', () => {
  const a = new Almacen();
  const r = a.nuevoRollo({ codigo: 'R1', metrosIniciales: 40 });
  // ajuste
  let p = L.planAjuste({ rollo: r, tot: a.tot('R1'), contado: 38.5, motivo: 'Conteo físico' });
  assert.ok(p.ok); a._add(p.movimientos);
  assert.equal(a.tot('R1').fisico, 38.5);
  assert.equal(L.planAjuste({ rollo: r, tot: a.tot('R1'), contado: 38.5, motivo: 'x' }).ok, false);
  assert.equal(L.planAjuste({ rollo: r, tot: a.tot('R1'), contado: 30, motivo: '' }).ok, false);
  // ajuste por debajo de lo reservado pide confirmación
  a.reservar('R1', 30);
  p = L.planAjuste({ rollo: r, tot: a.tot('R1'), contado: 20, motivo: 'Faltante' });
  assert.ok(p.requiereConfirmacion);
  // devolución
  p = L.planDevolucion({ rollo: r, tot: a.tot('R1'), metros: 1 });
  assert.ok(p.ok); a._add(p.movimientos);
  assert.equal(a.tot('R1').fisico, 39.5);
  p = L.planDevolucion({ rollo: r, tot: a.tot('R1'), metros: 5 });
  assert.ok(p.requiereConfirmacion, 'más que lo inicial pide confirmar');
  // ubicación
  p = L.planUbicacion({ rollo: r, nueva: 'Rack B, nivel 2' });
  assert.ok(p.ok);
  assert.equal(L.planUbicacion({ rollo: r, nueva: 'rack a' }).ok, false);
  // baja con reservas: bloqueada
  p = L.planBaja({ rollo: r, tot: a.tot('R1'), motivo: 'Dañado' });
  assert.equal(p.ok, false);
  assert.match(p.error, /reservados/);
  a.liberar(1);
  p = L.planBaja({ rollo: r, tot: a.tot('R1'), motivo: 'Dañado' });
  assert.ok(p.ok); a._add(p.movimientos); r.estado = 'baja';
  assert.equal(a.tot('R1').fisico, 0);
  assert.deepEqual(a.integridad(), []);
});

test('Consumo del trazo: largo × tendidos (sin errores de decimales)', () => {
  assert.equal(L.consumoTrazo({ largoM: 6.48, tendidos: 3 }), 19.44);
  assert.equal(L.consumoTrazo({ largoM: 1.1, tendidos: 3 }), 3.3);
  assert.equal(L.consumoTrazo({ largoM: 0.07, tendidos: 100 }), 7);
  assert.equal(L.leerNumero('6,48'), 6.48);
  assert.ok(Number.isNaN(L.leerNumero('abc')));
  assert.ok(Number.isNaN(L.leerNumero('')));
  const tr = [{ material: 'principal', largoM: 6.48, tendidos: 3 }, { material: 'principal', largoM: 2.2, tendidos: 2 }, { material: 'forro', largoM: 5, tendidos: 3 }];
  assert.deepEqual(L.consumoPedido(tr), { principal: 23.84, forro: 15, auxiliar: 0 });
  assert.deepEqual(L.validarTrazo({ anchoM: 1.42, largoM: 6.48, tendidos: 3, telaNombre: 'Magali' }), []);
  assert.equal(L.validarTrazo({ anchoM: 0, largoM: 6.48, tendidos: 2.5, telaNombre: '' }).length, 3);
});

test('Cobertura de tallas entre pedido y trazos', () => {
  const ped = [{ talla: '36', piezas: 3 }, { talla: '38', piezas: 3 }, { talla: '40', piezas: 3 }];
  const tr = [{ material: 'principal', tallas: [{ talla: '36', piezas: 3 }, { talla: '38', piezas: 2 }] }];
  const c = L.coberturaTallas(ped, tr);
  assert.deepEqual(c.map((x) => x.falta), [0, 1, 3]);
});

test('Validación de materiales: tono, ancho, metros y forro', () => {
  const a = new Almacen();
  a.nuevoRollo({ codigo: 'A', nombre: 'Crepé', color: 'Azul', tono: 'Marino', anchoCm: 150, metrosIniciales: 30 });
  a.nuevoRollo({ codigo: 'B', nombre: 'Crepé', color: 'Azul', tono: 'Rey', anchoCm: 150, metrosIniciales: 30 });
  a.nuevoRollo({ codigo: 'C', nombre: 'Crepé', color: 'Azul', tono: 'Marino', anchoCm: 120, metrosIniciales: 50 });
  a.nuevoRollo({ codigo: 'D', nombre: 'Crepé', color: 'Rojo', tono: '', anchoCm: 150, metrosIniciales: 50 });
  a.nuevoRollo({ codigo: 'F', nombre: 'Magali', color: 'Azul', tono: '', anchoCm: 150, metrosIniciales: 40, tipoMaterial: 'forro' });
  const mapa = L.indexarTotales(a.movs);

  // Pide tono Marino, trazo de 142 cm de ancho, 19.44 m
  let ev = L.evaluarMateriales({ rollos: a.rollos, mapaTot: mapa, requisito: { tipo: 'principal', nombre: 'crepe', color: 'azul', tono: 'marino' }, anchoTrazoCm: 142, metrosNecesarios: 19.44 });
  assert.equal(ev.estado, 'ok');
  assert.deepEqual(ev.compatibles.map((c) => c.rollo.codigo), ['A']);
  const motivos = Object.fromEntries(ev.descartados.map((d) => [d.rollo.codigo, d.motivos.join('|')]));
  assert.match(motivos.B, /Tono distinto/);
  assert.match(motivos.C, /Ancho insuficiente/);
  assert.match(motivos.D, /Color distinto/);

  assert.deepEqual(ev.checks, { existe: true, colorTono: true, ancho: true, metros: true });
  // Si pide ancho 160 cm, el color y tono existen pero ningún rollo es lo bastante ancho
  const anch = L.evaluarMateriales({ rollos: a.rollos, mapaTot: mapa, requisito: { tipo: 'principal', nombre: 'Crepé', color: 'Azul', tono: 'Marino' }, anchoTrazoCm: 160, metrosNecesarios: 10 });
  assert.deepEqual(anch.checks, { existe: true, colorTono: true, ancho: false, metros: false });
  const sinTono = L.evaluarMateriales({ rollos: a.rollos, mapaTot: mapa, requisito: { tipo: 'principal', nombre: 'Crepé', color: 'Azul', tono: 'Turquesa' }, metrosNecesarios: 10 });
  assert.deepEqual(sinTono.checks, { existe: true, colorTono: false, ancho: false, metros: false });

  // Sin tono en el pedido: A y B compatibles pero con aviso de tonos distintos
  ev = L.evaluarMateriales({ rollos: a.rollos, mapaTot: mapa, requisito: { tipo: 'principal', nombre: 'Crepé', color: 'Azul', tono: '' }, anchoTrazoCm: 142, metrosNecesarios: 40 });
  assert.equal(ev.compatibles.length, 2);
  assert.ok(ev.mensajes.some((m) => /tonos distintos/.test(m)));
  assert.ok(ev.mensajes.some((m) => /Ningún rollo alcanza/.test(m)));

  // Faltan metros
  ev = L.evaluarMateriales({ rollos: a.rollos, mapaTot: mapa, requisito: { tipo: 'principal', nombre: 'Crepé', color: 'Azul', tono: 'Marino' }, anchoTrazoCm: 142, metrosNecesarios: 45 });
  assert.equal(ev.estado, 'insuficiente');
  assert.match(ev.mensajes[0], /Faltan 15\.00 m/);

  // Tela inexistente
  ev = L.evaluarMateriales({ rollos: a.rollos, mapaTot: mapa, requisito: { tipo: 'principal', nombre: 'Satín', color: 'Azul' } });
  assert.equal(ev.estado, 'sin_material');

  // Forro (otro tipo de material) no se mezcla con tela principal
  ev = L.evaluarMateriales({ rollos: a.rollos, mapaTot: mapa, requisito: { tipo: 'forro', nombre: 'Magali', color: 'Azul' }, anchoTrazoCm: 142, metrosNecesarios: 15 });
  assert.equal(ev.estado, 'ok');
  ev = L.evaluarMateriales({ rollos: a.rollos, mapaTot: mapa, requisito: { tipo: 'principal', nombre: 'Magali', color: 'Azul' } });
  assert.equal(ev.estado, 'sin_material');

  // Un rollo sin tono registrado no se asume compatible cuando el pedido pide tono
  ev = L.evaluarMateriales({ rollos: a.rollos, mapaTot: mapa, requisito: { tipo: 'principal', nombre: 'Crepé', color: 'Rojo', tono: 'Bermellón' } });
  assert.match(ev.descartados.find((d) => d.rollo.codigo === 'D').motivos.join(), /no tiene tono registrado/);
});

test('Los metros reservados por otro pedido no cuentan como disponibles en la validación', () => {
  const a = new Almacen();
  a.nuevoRollo({ codigo: 'A', nombre: 'Crepé', color: 'Azul', metrosIniciales: 30 });
  a.reservar('A', 25);
  const ev = L.evaluarMateriales({ rollos: a.rollos, mapaTot: L.indexarTotales(a.movs), requisito: { tipo: 'principal', nombre: 'Crepé', color: 'Azul' }, metrosNecesarios: 10 });
  assert.equal(ev.estado, 'insuficiente');
  assert.equal(ev.totalDisponibleCm, 500);
});

test('Sugerencia de reparto entre rollos', () => {
  const r = L.sugerirAsignacion([{ codigo: 'A', disponibleCm: 1000 }, { codigo: 'B', disponibleCm: 3000 }], 1944);
  assert.deepEqual(r.asignacion, [{ codigo: 'A', cm: 1000 }, { codigo: 'B', cm: 944 }]);
  assert.equal(r.faltanteCm, 0);
  const s = L.sugerirAsignacion([{ codigo: 'A', disponibleCm: 500 }], 1944);
  assert.equal(s.faltanteCm, 1444);
});

test('Pedidos: orden por fecha y prioridad, resumen del panel', () => {
  const ps = [
    { id: 1, fechaEntrega: '2026-12-10', prioridad: 'baja', estado: 'listo_trazo' },
    { id: 2, fechaEntrega: '2026-12-05', prioridad: 'normal', estado: 'pendiente_material' },
    { id: 3, fechaEntrega: '2026-12-05', prioridad: 'alta', estado: 'listo_trazo' },
    { id: 4, fechaEntrega: '', prioridad: 'alta', estado: 'listo_trazo' },
    { id: 5, fechaEntrega: '2026-11-20', prioridad: 'alta', estado: 'finalizado' },
    { id: 6, fechaEntrega: '2026-11-30', prioridad: 'normal', estado: 'pendiente_muestra' },
  ];
  assert.deepEqual(L.ordenarPedidos(ps, 'fecha').map((p) => p.id), [5, 6, 3, 2, 1, 4]);
  assert.deepEqual(L.ordenarPedidos(ps, 'prioridad').map((p) => p.id), [5, 3, 4, 6, 2, 1]);
  assert.equal(L.diasHasta('2026-12-05', '2026-12-02'), 3);
  assert.equal(L.diasHasta('2026-11-30', '2026-12-02'), -2);

  const a = new Almacen();
  a.nuevoRollo({ codigo: 'A', metrosIniciales: 3 });
  a.nuevoRollo({ codigo: 'B', metrosIniciales: 60 });
  a.reservar('B', 10);
  const rs = L.resumenInicio({ rollos: a.rollos, mapaTot: L.indexarTotales(a.movs), pedidos: ps, umbralPocoM: 5, diasAlerta: 3, hoy: '2026-12-02' });
  assert.equal(rs.totalRollos, 2);
  assert.equal(rs.fisico, 63); assert.equal(rs.reservado, 10); assert.equal(rs.disponible, 53);
  assert.deepEqual(rs.pocos.map((x) => x.rollo.codigo), ['A']);
  assert.equal(rs.pendientes.length, 5);
  assert.deepEqual(rs.proximos.map((p) => p.id).sort(), [2, 3]);
  assert.deepEqual(rs.vencidos.map((p) => p.id), [6]);
  assert.deepEqual(rs.detenidos.map((p) => p.id), [2]);
});

test('El verificador detecta datos inconsistentes', () => {
  const a = new Almacen();
  a.nuevoRollo({ codigo: 'R1' });
  a.reservar('R1', 10);
  assert.deepEqual(a.integridad(), []);
  // Alguien "arregla" la reserva a mano sin movimiento: debe detectarse
  a.reservas[0].estado = 'consumida'; a.reservas[0].metrosReales = 10;
  assert.ok(a.integridad().some((p) => p.nivel === 'error'));
  // Movimiento huérfano
  const b = new Almacen();
  b.nuevoRollo({ codigo: 'R1' });
  b.movs.push({ id: 99, tipo: 'ajuste', rolloId: 'NOEXISTE', deltaFisico: 1, deltaReservado: 0 });
  assert.ok(b.integridad().some((p) => /no existe/.test(p.mensaje)));
});

test('Validación de respaldos', () => {
  assert.equal(L.validarRespaldo(null).ok, false);
  assert.equal(L.validarRespaldo({ app: 'otra' }).ok, false);
  const vacio = { app: 'inventario-textil', formato: 1, datos: Object.fromEntries(L.TABLAS.map((t) => [t, []])), fotos: [] };
  const v = L.validarRespaldo(vacio);
  assert.ok(v.ok);
  assert.equal(v.conteos.rollos, 0);
  assert.equal(L.validarRespaldo({ ...vacio, formato: 99 }).ok, false);
});

test('Sumas largas en centímetros no acumulan error de decimales', () => {
  const a = new Almacen();
  a.nuevoRollo({ codigo: 'R1', metrosIniciales: 100 });
  for (let i = 0; i < 100; i++) {
    a.reservar('R1', 0.1 + (i % 7) * 0.01);
    a.consumir(i + 1, 0.1 + (i % 7) * 0.01);
  }
  const t = a.tot('R1');
  assert.equal(t.reservadoCm, 0);
  assert.deepEqual(a.integridad(), []);
});
