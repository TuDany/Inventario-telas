// demo.js — Datos de prueba FICTICIOS: 5 rollos, 2 pedidos y 1 muestra.
// Todo queda marcado con esDemo (se ve «Prueba»), usa códigos DEMO-… y folios DEMO-COR-… para no gastar los reales,
// y se borra con un botón sin tocar nada de lo tuyo.

import * as D from './db.js';
import * as L from './logica.js';
import { prepararFoto } from './ui.js';

export const OBS_DEMO = 'DATOS DE PRUEBA (ficticios). Se pueden borrar desde Ajustes.';

/** Dibuja una foto ficticia (silueta sencilla) para probar las muestras. No es una prenda real. */
async function fotoFicticia(vista) {
  const c = document.createElement('canvas');
  c.width = 900; c.height = 1200;
  const g = c.getContext('2d');
  g.fillStyle = '#e8eaf2'; g.fillRect(0, 0, 900, 1200);
  g.fillStyle = '#26357a';
  g.beginPath();
  g.moveTo(380, 180); g.lineTo(520, 180); g.lineTo(560, 380); g.lineTo(700, 1080); g.lineTo(200, 1080); g.lineTo(340, 380); g.closePath();
  g.fill();
  g.fillStyle = '#1b2660';
  g.fillRect(340, 370, 220, 24);
  g.fillStyle = '#fff'; g.font = 'bold 54px sans-serif'; g.textAlign = 'center';
  g.fillText('FOTO DE PRUEBA', 450, 700);
  g.font = '40px sans-serif';
  g.fillText(vista === 'trasera' ? 'parte trasera' : 'parte frontal', 450, 760);
  const original = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9));
  const archivo = new File([original], `prueba-${vista}.jpg`, { type: 'image/jpeg' });
  return { vista, original: archivo, trabajo: await prepararFoto(archivo, 1600, 0.82) };
}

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
  const tallas = (lista) => lista.map(([talla, piezas]) => ({ talla, piezas }));

  const p1 = await D.guardarPedido({
    patron: 'P-DEMO-1', modelo: 'Vestido Lucía (ficticio)', maquilero: 'Maquilero de Prueba', descripcion: 'Vestido manga larga con forro. ' + OBS_DEMO,
    fechaRecepcion: en(-2), fechaEntrega: en(2), prioridad: 'alta', estado: 'listo_trazo', aprobMuestra: 'aprobada', aprobGraduacion: 'aprobada',
    renglones: [
      { tela: 'Crepé', color: 'Azul', tono: 'Marino', cliente: 'Cliente Prueba A', tallas: tallas([['36', 3], ['38', 3], ['40', 3]]) },
      { tela: 'Crepé', color: 'Azul', tono: 'Marino', cliente: 'Cliente Prueba B', tallas: tallas([['42', 3], ['44', 3]]) },
    ],
    materiales: [{ tipo: 'forro', tela: 'Magali', color: 'Negro', tono: '' }],
    observaciones: OBS_DEMO, esDemo: true,
  });
  if (!p1.ok) return p1;
  const tz = tallas([['36', 3], ['38', 3], ['40', 3], ['42', 3], ['44', 3]]);
  const t1 = await D.guardarTrazo({
    pedidoId: p1.id, modelo: 'Vestido Lucía (ficticio)', material: 'principal', telaNombre: 'Crepé', color: 'Azul', tono: 'Marino',
    anchoM: 1.42, largoM: 6.48, tendidos: 3, tallas: tz, observaciones: 'Ejemplo: 6.48 × 3 = 19.44 m. ' + OBS_DEMO, esDemo: true,
  });
  if (!t1.ok) return t1;
  const t2 = await D.guardarTrazo({
    pedidoId: p1.id, modelo: 'Vestido Lucía (ficticio)', material: 'forro', telaNombre: 'Magali', color: 'Negro', tono: '',
    anchoM: 1.4, largoM: 5.1, tendidos: 3, tallas: tz, observaciones: OBS_DEMO, esDemo: true,
  });
  if (!t2.ok) return t2;

  const p2 = await D.guardarPedido({
    patron: 'P-DEMO-2', modelo: 'Blusa Camila (ficticio)', maquilero: 'Maquilero de Prueba', descripcion: 'Casi no hay tela: sirve para probar las alertas. ' + OBS_DEMO,
    fechaRecepcion: en(-1), fechaEntrega: en(9), prioridad: 'normal', estado: 'pendiente_material', aprobMuestra: 'pendiente', aprobGraduacion: 'no_aplica',
    renglones: [{ tela: 'Satén floral', color: 'Rosa', tono: 'Empolvado', cliente: 'Cliente Prueba C', tallas: tallas([['S', 10], ['M', 12], ['L', 8]]) }],
    materiales: [], observaciones: OBS_DEMO, esDemo: true,
  });
  if (!p2.ok) return p2;

  // Una muestra con el mismo patrón que el primer pedido (queda SIN relacionar: la relación la confirmas tú).
  const fotos = [await fotoFicticia('frontal'), await fotoFicticia('trasera')];
  const m = await D.guardarMuestra({
    modelo: 'Vestido Lucía (ficticio)', patron: 'P-DEMO-1', descripcion: 'Muestra ficticia para probar la biblioteca. ' + OBS_DEMO,
    telaPrincipal: 'Crepé', color: 'Azul', tono: 'Marino', forro: 'Magali', manga: 'Larga', cuello: 'Redondo',
    accesorios: ['Cierre invisible 50 cm'], materiales: [{ nombre: 'Entretela', detalle: 'Solo en cuello' }], obsConfeccion: 'Ficticio.', observaciones: OBS_DEMO,
  }, fotos, { esDemo: true });
  if (!m.ok) return m;
  return { ok: true };
}
