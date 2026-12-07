// imagen.js — Cálculos sobre píxeles: preparar fotos para el OCR y mejorar fotos de muestras.
// Código puro (trabaja con arreglos de píxeles), sin inteligencia artificial y sin enviar nada a internet.

const tope = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

export function aGrises(rgba) {
  const g = new Uint8Array(rgba.length / 4);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j++) g[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  return g;
}

function integral(g, w, h) {
  const s = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let fila = 0;
    for (let x = 0; x < w; x++) { fila += g[y * w + x]; s[(y + 1) * (w + 1) + x + 1] = s[y * (w + 1) + x + 1] + fila; }
  }
  return s;
}

/** Blanco y negro según la luz de cada zona (aguanta sombras). 1 = tinta. */
export function binarizar(g, w, h, radio = Math.max(12, Math.round(w / 60)), factor = 0.82) {
  const s = integral(g, w, h);
  const bin = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radio), y1 = Math.min(h, y + radio + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radio), x1 = Math.min(w, x + radio + 1);
      const media = (s[y1 * (w + 1) + x1] - s[y0 * (w + 1) + x1] - s[y1 * (w + 1) + x0] + s[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      bin[y * w + x] = g[y * w + x] < media * factor ? 1 : 0;
    }
  }
  return bin;
}

/** Inclinación de la hoja en grados (entre −5 y 5), buscando el ángulo que mejor alinea los renglones. */
export function estimarAngulo(bin, w, h) {
  const pts = [];
  const salto = Math.max(1, Math.floor((w * h) / 600000));
  for (let i = 0; i < bin.length; i += salto) if (bin[i]) pts.push(i);
  if (pts.length < 200) return 0;
  const puntaje = (grados) => {
    const t = Math.tan(grados * Math.PI / 180);
    const filas = new Float64Array(h * 2);
    for (const i of pts) { const x = i % w, y = (i - x) / w; filas[Math.round(y - x * t + h / 2)]++; }
    let s = 0;
    for (const v of filas) s += v * v;
    return s;
  };
  let mejor = 0, mp = puntaje(0);
  for (let a = -5; a <= 5.001; a += 0.5) { const p = puntaje(a); if (p > mp) { mp = p; mejor = a; } }
  const centro = mejor;
  for (let a = centro - 0.4; a <= centro + 0.401; a += 0.1) { const p = puntaje(a); if (p > mp) { mp = p; mejor = a; } }
  return Math.round(mejor * 10) / 10;
}

export function enderezar(g, w, h, grados) {
  if (!grados) return g;
  const out = new Uint8Array(w * h).fill(255);
  const a = grados * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), mx = w / 2, my = h / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = c * (x - mx) - s * (y - my) + mx, sy = s * (x - mx) + c * (y - my) + my;
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) continue;
      const fx = sx - x0, fy = sy - y0, i = y0 * w + x0;
      out[y * w + x] = (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + w] * (1 - fx) + g[i + w + 1] * fx) * fy;
    }
  }
  return out;
}

/** Borra las rayas largas de la tabla, que confunden al OCR. Las letras son mucho más cortas. */
export function quitarLineas(bin, w, h) {
  const largoH = Math.max(50, Math.round(w * 0.045)), largoV = Math.max(40, Math.round(w * 0.028));
  const borrar = new Uint8Array(w * h);
  const marcar = (x, y, dx, dy) => { for (let k = -2; k <= 2; k++) { const xx = x + dx * k, yy = y + dy * k; if (xx >= 0 && yy >= 0 && xx < w && yy < h) borrar[yy * w + xx] = 1; } };
  for (let y = 0; y < h; y++) {
    let ini = 0, hueco = 0;
    for (let x = 0, n = 0; x <= w; x++) {
      const t = x < w && (bin[y * w + x] || (y > 0 && bin[(y - 1) * w + x]) || (y < h - 1 && bin[(y + 1) * w + x]));
      if (t) { if (!n) ini = x; n = x - ini + 1; hueco = 0; } else if (n && (x === w || ++hueco > 2)) { if (n >= largoH) for (let k = ini; k < ini + n; k++) marcar(k, y, 0, 1); n = 0; hueco = 0; }
    }
  }
  for (let x = 0; x < w; x++) {
    let ini = 0, hueco = 0;
    for (let y = 0, n = 0; y <= h; y++) {
      const t = y < h && (bin[y * w + x] || (x > 0 && bin[y * w + x - 1]) || (x < w - 1 && bin[y * w + x + 1]));
      if (t) { if (!n) ini = y; n = y - ini + 1; hueco = 0; } else if (n && (y === h || ++hueco > 2)) { if (n >= largoV) for (let k = ini; k < ini + n; k++) marcar(x, k, 1, 0); n = 0; hueco = 0; }
    }
  }
  const out = new Uint8Array(bin);
  for (let i = 0; i < out.length; i++) if (borrar[i]) out[i] = 0;
  return out;
}

function quitarMotas(bin, w, h) {
  const out = new Uint8Array(bin);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (bin[i] && bin[i - 1] + bin[i + 1] + bin[i - w] + bin[i + w] + bin[i - w - 1] + bin[i - w + 1] + bin[i + w - 1] + bin[i + w + 1] <= 1) out[i] = 0;
  }
  return out;
}

/** Foto de una hoja → imagen limpia en blanco y negro para el OCR. Devuelve píxeles RGBA. */
export function prepararParaOCR(rgba, w, h) {
  let g = aGrises(rgba);
  const angulo = estimarAngulo(binarizar(g, w, h), w, h);
  g = enderezar(g, w, h, angulo);
  const bin = quitarMotas(quitarLineas(binarizar(g, w, h), w, h), w, h);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0, j = 0; i < bin.length; i++, j += 4) { const v = bin[i] ? 0 : 255; out[j] = out[j + 1] = out[j + 2] = v; out[j + 3] = 255; }
  return { data: out, angulo };
}

// ---------- Mejora de fotografías (opción B) ----------
// Solo ajustes de luz, color, nitidez y fondo. No se dibuja ni se inventa nada de la prenda.

export const AJUSTES_NEUTROS = { autoLuz: false, brillo: 0, contraste: 0, sombras: 0, saturacion: 0, nitidez: 0, suavizar: false, fondo: 0 };

function percentiles(rgba, bajo, alto) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < rgba.length; i += 16) hist[(rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8]++;
  const total = hist.reduce((a, b) => a + b, 0);
  let s = 0, a = 0, b = 255;
  for (let v = 0; v < 256; v++) { s += hist[v]; if (s >= total * bajo) { a = v; break; } }
  s = 0;
  for (let v = 255; v >= 0; v--) { s += hist[v]; if (s >= total * (1 - alto)) { b = v; break; } }
  return [a, b];
}

/** Tabla de luz: la misma curva para R, G y B, así los colores conservan su tono. */
function curva(rgba, a) {
  const lut = new Uint8ClampedArray(256);
  let lo = 0, hi = 255;
  if (a.autoLuz) { [lo, hi] = percentiles(rgba, 0.005, 0.995); if (hi - lo < 60) { lo = Math.max(0, lo - 30); hi = Math.min(255, hi + 30); } }
  const c = 1 + a.contraste / 100;
  for (let v = 0; v < 256; v++) {
    let x = Math.min(1, Math.max(0, (v - lo) / (hi - lo || 1)));
    if (a.sombras) x += (a.sombras / 100) * 0.55 * x * (1 - x) * (1 - x) * 2.2; // levanta solo las zonas oscuras
    x = (x - 0.5) * c + 0.5 + a.brillo / 250;
    lut[v] = x * 255;
  }
  return lut;
}

function desenfocar(rgba, w, h) {
  const out = new Uint8ClampedArray(rgba);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = (y * w + x) * 4;
    for (let k = 0; k < 3; k++) {
      const p = i + k, fw = w * 4;
      out[p] = (rgba[p] * 4 + (rgba[p - 4] + rgba[p + 4] + rgba[p - fw] + rgba[p + fw]) * 2 + rgba[p - fw - 4] + rgba[p - fw + 4] + rgba[p + fw - 4] + rgba[p + fw + 4]) / 16;
    }
  }
  return out;
}

/** Zona de fondo liso conectada con los bordes de la foto. Devuelve 1 donde es fondo. */
export function mascaraFondo(rgba, w, h, tolerancia) {
  const m = new Uint8Array(w * h);
  const pila = [];
  const dif = (i, r, g, b) => Math.abs(rgba[i * 4] - r) + Math.abs(rgba[i * 4 + 1] - g) + Math.abs(rgba[i * 4 + 2] - b);
  const semillas = [];
  for (let x = 0; x < w; x += 4) semillas.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y += 4) semillas.push(y * w, y * w + w - 1);
  // color de referencia: la mediana de los bordes
  const med = [0, 1, 2].map((k) => { const v = semillas.map((i) => rgba[i * 4 + k]).sort((a, b) => a - b); return v[v.length >> 1]; });
  for (const i of semillas) if (dif(i, ...med) <= tolerancia * 2.5) { m[i] = 1; pila.push(i); }
  const paso = Math.max(6, tolerancia * 0.4);
  while (pila.length) {
    const i = pila.pop(), x = i % w, y = (i - x) / w;
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j < 0 || m[j]) continue;
      if (dif(j, r, g, b) <= paso && dif(j, ...med) <= tolerancia * 3.2) { m[j] = 1; pila.push(j); }
    }
  }
  return m;
}

function aclararFondo(rgba, w, h, fuerza) {
  const m = mascaraFondo(rgba, w, h, 10 + fuerza * 0.5);
  // borde suave de 2 píxeles para que no se vea recortado
  const suave = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) { s += m[yy * w + xx]; n++; } }
    suave[y * w + x] = m[y * w + x] ? s / n : 0;
  }
  for (let i = 0; i < suave.length; i++) {
    const a = suave[i] * 0.94;
    if (!a) continue;
    const j = i * 4;
    rgba[j] = rgba[j] * (1 - a) + 246 * a; rgba[j + 1] = rgba[j + 1] * (1 - a) + 246 * a; rgba[j + 2] = rgba[j + 2] * (1 - a) + 244 * a;
  }
}

/** Aplica los ajustes y devuelve píxeles NUEVOS (no modifica los originales). */
export function mejorar(rgba, w, h, ajustes) {
  const a = { ...AJUSTES_NEUTROS, ...ajustes };
  let out = a.suavizar ? desenfocar(rgba, w, h) : new Uint8ClampedArray(rgba);
  const lut = curva(out, a);
  const sat = 1 + a.saturacion / 100;
  for (let i = 0; i < out.length; i += 4) {
    let r = lut[out[i]], g = lut[out[i + 1]], b = lut[out[i + 2]];
    if (a.saturacion) { const l = (r * 77 + g * 150 + b * 29) >> 8; r = tope(l + (r - l) * sat); g = tope(l + (g - l) * sat); b = tope(l + (b - l) * sat); }
    out[i] = r; out[i + 1] = g; out[i + 2] = b;
  }
  if (a.fondo > 0) aclararFondo(out, w, h, a.fondo);
  if (a.nitidez > 0) {
    const borroso = desenfocar(out, w, h), k = a.nitidez / 55;
    const fino = new Uint8ClampedArray(out);
    for (let i = 0; i < out.length; i += 4) for (let c = 0; c < 3; c++) fino[i + c] = out[i + c] + (out[i + c] - borroso[i + c]) * k;
    out = fino;
  }
  return out;
}

/** Quita una mota o pelusa: rellena un círculo pequeño con los colores que lo rodean. Modifica el arreglo. */
export function retocar(rgba, w, h, cx, cy, radio) {
  const borde = [];
  for (let k = 0; k < 24; k++) {
    const x = Math.round(cx + Math.cos(k / 24 * 2 * Math.PI) * (radio + 2)), y = Math.round(cy + Math.sin(k / 24 * 2 * Math.PI) * (radio + 2));
    if (x >= 0 && y >= 0 && x < w && y < h) { const i = (y * w + x) * 4; borde.push([x, y, rgba[i], rgba[i + 1], rgba[i + 2]]); }
  }
  if (!borde.length) return rgba;
  for (let y = Math.max(0, Math.floor(cy - radio)); y <= Math.min(h - 1, Math.ceil(cy + radio)); y++) {
    for (let x = Math.max(0, Math.floor(cx - radio)); x <= Math.min(w - 1, Math.ceil(cx + radio)); x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d > radio) continue;
      let r = 0, g = 0, b = 0, s = 0;
      for (const p of borde) { const q = 1 / (((p[0] - x) ** 2 + (p[1] - y) ** 2) ** 1.5 + 0.5); r += p[2] * q; g += p[3] * q; b += p[4] * q; s += q; }
      const mezcla = Math.min(1, (radio - d) / (radio * 0.3 || 1));
      const i = (y * w + x) * 4;
      rgba[i] = rgba[i] * (1 - mezcla) + (r / s) * mezcla; rgba[i + 1] = rgba[i + 1] * (1 - mezcla) + (g / s) * mezcla; rgba[i + 2] = rgba[i + 2] * (1 - mezcla) + (b / s) * mezcla;
    }
  }
  return rgba;
}
