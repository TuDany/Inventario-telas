// demo.js — Datos de prueba FICTICIOS. Todo queda marcado con esDemo y se borra con un botón.
// Los rollos usan códigos DEMO-001… para no consumir la numeración de los rollos reales.

import * as D from './db.js';
import * as L from './logica.js';

export const OBS_DEMO = 'DATOS DE PRUEBA (ficticios). Se pueden borrar desde Configuración.';

export async function cargarDemo() {
  const base = { proveedor: 'Proveedor Ficticio SA', recibio: 'Prueba', observaciones: OBS_DEMO, fechaRecepcion: L.hoyISO() };
  const rollos = [
    { codigo: 'DEMO-001', tipoMaterial: 'principal', nombre: 'Crepé', tipoTela: 'Poliéster', color: 'Azul', tono: 'Marino', anchoCm: 150, metrosIniciales: 50, ubicacion: 'Rack A, nivel 1', estampado: 'Liso' },
    { codigo: 'DEMO-002', tipoMaterial: 'principal', nombre: 'Crepé', tipoTela: 'Poliéster', color: 'Azul', tono: 'Rey', anchoCm: 150, metrosIniciales: 32.5, ubicacion: 'Rack A, nivel 2', estampado: 'Liso' },
    { codigo: 'DEMO-003', tipoMaterial: 'principal', nombre: 'Crepé', tipoTela: 'Poliéster', color: 'Azul', tono: 'Marino', anchoCm: 138, metrosIniciales: 40, ubicacion: 'Rack B, nivel 1', estampado: 'Liso' },
    { codigo: 'DEMO-004', tipoMaterial: 'forro', nombre: 'Magali', tipoTela: 'Forro', color: 'Negro', tono: '', anchoCm: 145, metrosIniciales: 60, ubicacion: 'Pasillo 3', estampado: 'Liso' },
    { codigo: 'DEMO-005', tipoMaterial: 'principal', nombre: 'Satén floral', tipoTela: 'Satén', color: 'Rosa', tono: 'Empolvado', anchoCm: 140, metrosIniciales: 4.2, ubicacion: 'Piso, junto a la mesa de corte', estampado: 'Floral', colorFondo: 'Rosa claro' },
  ];
  for (const r of rollos) {
    const res = await D.crearRollo({ ...base, ...r }, {}, { codigo: r.codigo, esDemo: true });
    if (!res.ok && !/Ya existe/.test(res.error)) return res;
  }
  const hoy = new Date();
  const en = (d) => L.hoyISO(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + d));
  const p1 = await D.guardarPedido({
    numero: 'DEMO-P1', modelo: 'Vestido Lucía (ficticio)', fechaRecepcion: en(-2), fechaEntrega: en(2), prioridad: 'alta', estado: 'listo_trazo',
    tallas: [36, 38, 40, 42, 44].map((t) => ({ talla: String(t), piezas: 3 })),
    telaPrincipal: { nombre: 'Crepé', color: 'Azul', tono: 'Marino' }, requiereForro: true, forro: { nombre: 'Magali', color: 'Negro', tono: '' },
    aprobMuestra: 'aprobada', aprobGraduacion: 'aprobada', observaciones: OBS_DEMO, esDemo: true,
  });
  if (p1.ok) {
    await D.guardarTrazo({
      pedidoId: p1.id, modelo: 'Vestido Lucía (ficticio)', material: 'principal', telaNombre: 'Crepé', color: 'Azul', tono: 'Marino',
      anchoM: 1.42, largoM: 6.48, tendidos: 3, tallas: [36, 38, 40, 42, 44].map((t) => ({ talla: String(t), piezas: 3 })),
      observaciones: 'Ejemplo del enunciado: 6.48 × 3 = 19.44 m. ' + OBS_DEMO, esDemo: true,
    });
    await D.guardarTrazo({
      pedidoId: p1.id, modelo: 'Vestido Lucía (ficticio)', material: 'forro', telaNombre: 'Magali', color: 'Negro', tono: '',
      anchoM: 1.4, largoM: 5.1, tendidos: 3, tallas: [36, 38, 40, 42, 44].map((t) => ({ talla: String(t), piezas: 3 })),
      observaciones: OBS_DEMO, esDemo: true,
    });
  }
  await D.guardarPedido({
    numero: 'DEMO-P2', modelo: 'Blusa Camila (ficticio)', fechaRecepcion: en(-1), fechaEntrega: en(9), prioridad: 'normal', estado: 'pendiente_material',
    tallas: [{ talla: 'S', piezas: 10 }, { talla: 'M', piezas: 12 }, { talla: 'L', piezas: 8 }],
    telaPrincipal: { nombre: 'Satén floral', color: 'Rosa', tono: 'Empolvado' }, requiereForro: false,
    aprobMuestra: 'pendiente', aprobGraduacion: 'no_aplica', observaciones: 'Casi no hay tela: sirve para probar las alertas. ' + OBS_DEMO, esDemo: true,
  });
  await D.guardarPedido({
    numero: 'DEMO-P3', modelo: 'Pantalón Mateo (ficticio)', fechaRecepcion: en(-6), fechaEntrega: en(-1), prioridad: 'baja', estado: 'pendiente_muestra',
    tallas: [{ talla: '30', piezas: 6 }, { talla: '32', piezas: 6 }],
    telaPrincipal: { nombre: 'Gabardina', color: 'Beige', tono: '' }, requiereForro: false,
    aprobMuestra: 'pendiente', aprobGraduacion: 'pendiente', observaciones: 'Vencido y sin tela registrada. ' + OBS_DEMO, esDemo: true,
  });
  return { ok: true };
}
