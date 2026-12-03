// qr.js — Generador de códigos QR sin librerías externas.
// Modo byte (UTF-8), corrección de errores M (o L), versiones 1 a 10 (hasta ~210 caracteres).
// Se valida en pruebas/qr_prueba.mjs + pruebas/qr_decodifica.py contra un decodificador real.

const BLOQUES = {
  // versión: [bytes de corrección por bloque, [[cantidad de bloques, bytes de datos por bloque], ...]]
  M: { 1: [10, [[1, 16]]], 2: [16, [[1, 28]]], 3: [26, [[1, 44]]], 4: [18, [[2, 32]]], 5: [24, [[2, 43]]], 6: [16, [[4, 27]]], 7: [18, [[4, 31]]], 8: [22, [[2, 38], [2, 39]]], 9: [22, [[3, 36], [2, 37]]], 10: [26, [[4, 43], [1, 44]]] },
  L: { 1: [7, [[1, 19]]], 2: [10, [[1, 34]]], 3: [15, [[1, 55]]], 4: [20, [[1, 80]]], 5: [26, [[1, 108]]], 6: [18, [[2, 68]]], 7: [20, [[2, 78]]], 8: [24, [[2, 97]]], 9: [30, [[2, 116]]], 10: [18, [[2, 68], [2, 69]]] },
};
const BITS_NIVEL = { L: 1, M: 0 };
const ALINEACION = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };

// ----- Reed-Solomon sobre GF(256) -----
function gfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}
function rsDivisor(grado) {
  const r = new Array(grado).fill(0);
  r[grado - 1] = 1;
  let raiz = 1;
  for (let i = 0; i < grado; i++) {
    for (let j = 0; j < grado; j++) {
      r[j] = gfMul(r[j], raiz);
      if (j + 1 < grado) r[j] ^= r[j + 1];
    }
    raiz = gfMul(raiz, 2);
  }
  return r;
}
function rsResto(datos, divisor) {
  const r = divisor.map(() => 0);
  for (const b of datos) {
    const f = b ^ r.shift();
    r.push(0);
    divisor.forEach((c, i) => { r[i] ^= gfMul(c, f); });
  }
  return r;
}

const bit = (n, i) => ((n >>> i) & 1) !== 0;

/** Devuelve { version, size, mod } donde mod[y][x] es true si el módulo es oscuro. */
export function matrizQR(texto, nivel = 'M') {
  const datos = new TextEncoder().encode(String(texto));
  const tabla = BLOQUES[nivel];
  if (!tabla) throw new Error('Nivel de corrección no soportado');

  let version = 0;
  for (let v = 1; v <= 10; v++) {
    const capCw = tabla[v][1].reduce((s, [n, d]) => s + n * d, 0);
    if (4 + (v <= 9 ? 8 : 16) + datos.length * 8 <= capCw * 8) { version = v; break; }
  }
  if (!version) throw new Error('El texto es demasiado largo para el código QR.');

  const [eccPorBloque, grupos] = tabla[version];
  const capCw = grupos.reduce((s, [n, d]) => s + n * d, 0);

  // 1) Bits de datos
  const bits = [];
  const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  push(0b0100, 4);
  push(datos.length, version <= 9 ? 8 : 16);
  for (const b of datos) push(b, 8);
  push(0, Math.min(4, capCw * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let pad = 0xec; bits.length < capCw * 8; pad ^= 0xec ^ 0x11) push(pad, 8);
  const cw = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    cw.push(b);
  }

  // 2) Bloques + corrección de errores + intercalado
  const divisor = rsDivisor(eccPorBloque);
  const bloques = [];
  let pos = 0;
  for (const [n, d] of grupos) {
    for (let i = 0; i < n; i++) {
      const dat = cw.slice(pos, pos + d);
      pos += d;
      bloques.push({ dat, ecc: rsResto(dat, divisor) });
    }
  }
  const final = [];
  const maxD = Math.max(...bloques.map((b) => b.dat.length));
  for (let i = 0; i < maxD; i++) for (const b of bloques) if (i < b.dat.length) final.push(b.dat[i]);
  for (let i = 0; i < eccPorBloque; i++) for (const b of bloques) final.push(b.ecc[i]);

  // 3) Matriz
  const size = version * 4 + 17;
  const mod = Array.from({ length: size }, () => new Array(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const setFn = (x, y, oscuro) => { mod[y][x] = oscuro; fn[y][x] = true; };

  for (let i = 0; i < size; i++) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0); }
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        const x = cx + dx, y = cy + dy;
        if (x >= 0 && x < size && y >= 0 && y < size) setFn(x, y, d !== 2 && d !== 4);
      }
    }
  };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  const al = ALINEACION[version];
  for (let i = 0; i < al.length; i++) {
    for (let j = 0; j < al.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setFn(al[i] + dx, al[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }

  const dibujarFormato = (mascara) => {
    const data = (BITS_NIVEL[nivel] << 3) | mascara;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const b = ((data << 10) | rem) ^ 0x5412;
    for (let i = 0; i <= 5; i++) setFn(8, i, bit(b, i));
    setFn(8, 7, bit(b, 6)); setFn(8, 8, bit(b, 7)); setFn(7, 8, bit(b, 8));
    for (let i = 9; i < 15; i++) setFn(14 - i, 8, bit(b, i));
    for (let i = 0; i < 8; i++) setFn(size - 1 - i, 8, bit(b, i));
    for (let i = 8; i < 15; i++) setFn(8, size - 15 + i, bit(b, i));
    setFn(8, size - 8, true);
  };
  dibujarFormato(0);

  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const b = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const c = bit(b, i);
      const a = size - 11 + (i % 3);
      const k = Math.floor(i / 3);
      setFn(a, k, c); setFn(k, a, c);
    }
  }

  // Datos en zigzag
  let bi = 0;
  for (let derecha = size - 1; derecha >= 1; derecha -= 2) {
    if (derecha === 6) derecha = 5;
    for (let v = 0; v < size; v++) {
      for (let j = 0; j < 2; j++) {
        const x = derecha - j;
        const arriba = ((derecha + 1) & 2) === 0;
        const y = arriba ? size - 1 - v : v;
        if (!fn[y][x] && bi < final.length * 8) {
          mod[y][x] = bit(final[bi >>> 3], 7 - (bi & 7));
          bi++;
        }
      }
    }
  }

  // 4) Máscara con menor penalización
  const aplicarMascara = (m) => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let inv;
        switch (m) {
          case 0: inv = (x + y) % 2 === 0; break;
          case 1: inv = y % 2 === 0; break;
          case 2: inv = x % 3 === 0; break;
          case 3: inv = (x + y) % 3 === 0; break;
          case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
          case 5: inv = ((x * y) % 2) + ((x * y) % 3) === 0; break;
          case 6: inv = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
          default: inv = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
        }
        if (!fn[y][x] && inv) mod[y][x] = !mod[y][x];
      }
    }
  };

  const penalizacion = () => {
    let p = 0;
    const linea = (get) => {
      // regla 1: rachas >= 5, y regla 3: patrón 1011101 con 4 claros a un lado
      let racha = 1;
      for (let i = 1; i < size; i++) {
        if (get(i) === get(i - 1)) { racha++; } else { if (racha >= 5) p += 3 + (racha - 5); racha = 1; }
      }
      if (racha >= 5) p += 3 + (racha - 5);
      const L = (i) => (i < 0 || i >= size ? false : get(i));
      for (let i = 0; i + 6 < size; i++) {
        if (L(i) && !L(i + 1) && L(i + 2) && L(i + 3) && L(i + 4) && !L(i + 5) && L(i + 6)) {
          const antes = !L(i - 1) && !L(i - 2) && !L(i - 3) && !L(i - 4);
          const despues = !L(i + 7) && !L(i + 8) && !L(i + 9) && !L(i + 10);
          if (antes) p += 40;
          if (despues) p += 40;
        }
      }
    };
    for (let y = 0; y < size; y++) linea((x) => mod[y][x]);
    for (let x = 0; x < size; x++) linea((y) => mod[y][x]);
    for (let y = 0; y < size - 1; y++) {
      for (let x = 0; x < size - 1; x++) {
        const c = mod[y][x];
        if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) p += 3;
      }
    }
    let oscuros = 0;
    for (const fila of mod) for (const c of fila) if (c) oscuros++;
    const total = size * size;
    p += (Math.ceil(Math.abs(oscuros * 20 - total * 10) / total) - 1) * 10;
    return p;
  };

  let mejor = 0, mejorP = Infinity;
  for (let m = 0; m < 8; m++) {
    aplicarMascara(m);
    dibujarFormato(m);
    const p = penalizacion();
    if (p < mejorP) { mejorP = p; mejor = m; }
    aplicarMascara(m);
  }
  aplicarMascara(mejor);
  dibujarFormato(mejor);
  return { version, size, mod };
}

/** SVG listo para insertar en la página o imprimir. */
export function qrSvg(texto, { margen = 4, nivel = 'M', color = '#000', fondo = '#fff' } = {}) {
  const { size, mod } = matrizQR(texto, nivel);
  let d = '';
  for (let y = 0; y < size; y++) {
    let x = 0;
    while (x < size) {
      if (mod[y][x]) {
        let n = 1;
        while (x + n < size && mod[y][x + n]) n++;
        d += `M${x + margen} ${y + margen}h${n}v1h-${n}z`;
        x += n;
      } else x++;
    }
  }
  const t = size + margen * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${t} ${t}" shape-rendering="crispEdges" role="img" aria-label="Código QR"><rect width="${t}" height="${t}" fill="${fondo}"/><path d="${d}" fill="${color}"/></svg>`;
}

/** Dibuja el QR en un contexto de canvas, en la esquina (x, y) con lado `lado` px (incluye margen). */
export function dibujarQREnCanvas(ctx, texto, x, y, lado, { margen = 4, nivel = 'M' } = {}) {
  const { size, mod } = matrizQR(texto, nivel);
  const t = size + margen * 2;
  const escala = Math.floor(lado / t) || 1;
  const usado = escala * t;
  const ox = x + Math.floor((lado - usado) / 2);
  const oy = y + Math.floor((lado - usado) / 2);
  ctx.fillStyle = '#fff';
  ctx.fillRect(ox, oy, usado, usado);
  ctx.fillStyle = '#000';
  for (let yy = 0; yy < size; yy++) for (let xx = 0; xx < size; xx++) {
    if (mod[yy][xx]) ctx.fillRect(ox + (xx + margen) * escala, oy + (yy + margen) * escala, escala, escala);
  }
}
