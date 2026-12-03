// Genera un .xlsx y un .csv con el exportador de la app para validarlos con openpyxl / LibreOffice.
import { crearXlsx, crearCsv, tablasExportables } from '../sitio/exportar.js';
import * as L from '../sitio/logica.js';
import fs from 'node:fs';
const rollos = [{ codigo: 'ROL-0001', tipoMaterial: 'principal', nombre: 'Crepé "azul" & <más>', anchoCm: 150, metrosIniciales: 50, estado: 'activo', ubicacion: 'Rack A, nivel 1', color: 'Azul', tono: 'Marino', observaciones: 'línea 1\nlínea 2 ñ é', esDemo: true }];
const movimientos = [{ id: 1, tipo: 'entrada', rolloId: 'ROL-0001', metros: 50, deltaFisico: 50, deltaReservado: 0, fecha: '2026-12-02T10:00:00.000Z' }];
const est = { rollos, movimientos, reservas: [], pedidos: [], trazos: [], ubicaciones: [{ nombre: 'Rack A, nivel 1' }], mapaTot: L.indexarTotales(movimientos) };
const tablas = tablasExportables(est);
const x = crearXlsx(tablas);
fs.writeFileSync(process.argv[2], Buffer.from(await x.arrayBuffer()));
const c = crearCsv(tablas[0].columnas, tablas[0].filas);
fs.writeFileSync(process.argv[3], Buffer.from(await c.arrayBuffer()));
console.log('hojas:', tablas.map((t) => t.nombre).join(', '));
