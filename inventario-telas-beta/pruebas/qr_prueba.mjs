// Genera matrices QR para muchos textos y las guarda en JSON; qr_decodifica.py las decodifica con OpenCV.
import { matrizQR } from '../sitio/qr.js';
import fs from 'node:fs';

const casos = [];
const base = 'https://ejemplo.github.io/inventario-telas/#/rollo/';
const textos = ['R', 'ROL-0001', 'ROL-0123', 'DEMO-001', 'Ñandú ✓', base + 'ROL-0001', base + 'ROL-0001' + 'x'.repeat(30)];
for (let n = 10; n <= 215; n += 7) textos.push('A'.repeat(n));
for (let n = 20; n <= 200; n += 13) textos.push(base + 'ROL-' + 'z'.repeat(n));
for (const nivel of ['M', 'L']) {
  for (const t of textos) {
    try {
      const { version, size, mod } = matrizQR(t, nivel);
      casos.push({ texto: t, nivel, version, size, filas: mod.map((f) => f.map((c) => (c ? 1 : 0)).join('')) });
    } catch (e) {
      casos.push({ texto: t, nivel, error: String(e.message) });
    }
  }
}
const salida = process.argv[2] || '/tmp/qr_casos.json';
fs.writeFileSync(salida, JSON.stringify(casos));
const vers = {};
for (const c of casos) if (c.version) vers[c.version] = (vers[c.version] || 0) + 1;
console.log('casos:', casos.length, 'versiones cubiertas:', vers, 'sin generar:', casos.filter((c) => c.error).length);
