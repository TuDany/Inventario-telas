// hoja.js — Interpreta lo que el OCR leyó de la hoja de pedido.
// Código puro (sin pantalla): se puede probar con Node.
//
// REGLA PRINCIPAL: no inventar. Lo que no se encuentra queda vacío y «pendiente»;
// lo que se leyó con poca seguridad queda marcado «revisar». Nada se guarda sin que se confirme.

import { normalizar } from './logica.js';

const CONF_MINIMA = 40;   // menos que esto: no se rellena, solo se muestra como «leído»
const CONF_SEGURA = 75;   // menos que esto: se rellena pero se pide revisar

// ---------- Palabras y líneas ----------

/** Convierte la salida TSV de Tesseract en palabras con posición. */
export function leerTSV(tsv) {
  const out = [];
  for (const linea of String(tsv || '').split(/\r?\n/)) {
    const c = linea.split('\t');
    if (c.length < 12 || c[0] !== '5') continue;
    const [left, top, width, height] = [6, 7, 8, 9].map((i) => Number(c[i]));
    out.push({ text: c.slice(11).join(' '), conf: Number(c[10]), x0: left, y0: top, x1: left + width, y1: top + height });
  }
  return out;
}

/** Une dos pasadas del OCR sobre la misma imagen: por cada zona se queda con la lectura más segura. */
export function unirLecturas(principal, extra) {
  const out = [...principal];
  const dentro = (a, b) => { const x = (a.x0 + a.x1) / 2, y = (a.y0 + a.y1) / 2; return x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1; };
  for (const w of extra) {
    const choca = out.filter((o) => dentro(o, w) || dentro(w, o));
    if (!choca.length) out.push(w);
    else if (choca.length === 1 && w.conf > choca[0].conf + 8) out[out.indexOf(choca[0])] = w;
  }
  return out;
}

const limpiarTexto = (t) => String(t || '').replace(/^[|¦\[\]{}()_~`´'"«»]+|[|¦\[\]{}_~`´'"«»]+$/g, '').trim();
const mediana = (xs) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const cx = (w) => (w.x0 + w.x1) / 2;
const cy = (w) => (w.y0 + w.y1) / 2;

function prepararPalabras(palabras) {
  return palabras
    .map((w) => ({ ...w, text: limpiarTexto(w.text) }))
    .filter((w) => w.text && !/^[-—–=.,:;|!]+$/.test(w.text) && w.conf >= 0 && !(w.conf < 30 && w.text.length <= 3 && !/\d/.test(w.text)));
}

/** Inclinación de la foto, estimada con palabras vecinas de un mismo renglón. */
function pendienteDe(ws, h) {
  const ps = [];
  for (const a of ws) {
    let mejor = null;
    for (const b of ws) {
      if (b.x0 <= a.x1 || Math.abs(cy(b) - cy(a)) > h * 0.9 || b.x0 - a.x1 > h * 8) continue;
      if (!mejor || b.x0 < mejor.x0) mejor = b;
    }
    if (mejor && cx(mejor) - cx(a) > h * 2) ps.push((cy(mejor) - cy(a)) / (cx(mejor) - cx(a)));
  }
  const m = mediana(ps);
  return Math.abs(m) < 0.2 ? m : 0;
}

export function agruparLineas(palabras) {
  const ws = prepararPalabras(palabras);
  const h = mediana(ws.map((w) => w.y1 - w.y0)) || 20;
  const m = pendienteDe(ws, h);
  const rect = ws.map((w) => ({ ...w, yc: cy(w) - m * cx(w) })).sort((a, b) => a.yc - b.yc);
  const lineas = [];
  for (const w of rect) {
    const l = lineas[lineas.length - 1];
    if (l && Math.abs(w.yc - l.yc) <= h * 0.65) { l.ws.push(w); l.yc = l.ws.reduce((s, x) => s + x.yc, 0) / l.ws.length; } else lineas.push({ yc: w.yc, ws: [w] });
  }
  for (const l of lineas) l.ws.sort((a, b) => a.x0 - b.x0);
  return { lineas, h };
}

// ---------- Comparación tolerante de etiquetas ----------

function distancia(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const base = (t) => normalizar(t).replace(/[^a-z0-9ñ]/g, '');
function parecida(palabra, objetivo) {
  const p = base(palabra);
  if (p === objetivo) return true;
  const tol = objetivo.length >= 9 ? 2 : objetivo.length >= 5 ? 1 : 0;
  return tol > 0 && Math.abs(p.length - objetivo.length) <= tol && distancia(p, objetivo) <= tol;
}

const ETIQUETAS = [
  ['patron', [['patron']]],
  ['modelo', [['modelo']]],
  ['corte', [['no', 'corte'], ['nocorte'], ['num', 'corte'], ['n', 'corte'], ['numero', 'de', 'corte']]],
  ['maquilero', [['maquilero'], ['maquilador']]],
  ['descripcion', [['descripcion']]],
  ['fechaEntrega', [['fecha', 'de', 'entrega'], ['fecha', 'entrega'], ['fechaentrega'], ['entrega']]],
];

function buscarEtiquetas(ws) {
  const halladas = [];
  let i = 0;
  while (i < ws.length) {
    let mejor = null;
    for (const [campo, variantes] of ETIQUETAS) {
      for (const v of variantes) {
        // una sola palabra puede traer la etiqueta pegada al valor: «Modelo:Lucía»
        const pegada = v.length === 1 && ws[i].text.includes(':') && parecida(ws[i].text.split(':')[0], v[0]);
        const n = pegada ? 1 : v.length;
        if (pegada || (i + n <= ws.length && v.every((p, k) => parecida(ws[i + k].text, p)))) {
          if (!mejor || n > mejor.n) mejor = { campo, ini: i, n, resto: pegada ? ws[i].text.slice(ws[i].text.indexOf(':') + 1).trim() : '' };
        }
      }
    }
    if (mejor) { halladas.push(mejor); i += mejor.n; } else i++;
  }
  return halladas;
}

// ---------- Campos ----------

function campoDe(palabras) {
  const ws = palabras.filter((w) => !/^[_.:\-]+$/.test(w.text));
  if (!ws.length) return { valor: '', estado: 'pendiente', leido: '' };
  const texto = ws.map((w) => w.text).join(' ').replace(/^[:\-=.\s]+/, '').replace(/[_]{2,}/g, '').trim();
  if (!texto) return { valor: '', estado: 'pendiente', leido: '' };
  const conf = Math.min(...ws.map((w) => w.conf));
  if (conf < CONF_MINIMA) return { valor: '', estado: 'pendiente', leido: texto };
  return { valor: texto, estado: conf < CONF_SEGURA ? 'revisar' : 'ok', leido: texto };
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** 'AAAA-MM-DD' solo si el texto trae día, mes y año completos y la fecha existe. */
export function leerFecha(texto) {
  const t = normalizar(texto).replace(/\bdel?\b/g, ' ').replace(/\s+/g, ' ').trim();
  let d, m, y;
  let r = /(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{2,4})/.exec(t);
  if (r) { [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])]; } else {
    r = /(\d{1,2})\s*[\/\-. ]\s*([a-z]{3,10})\.?\s*[\/\-. ]\s*(\d{2,4})/.exec(t);
    if (!r) return '';
    d = Number(r[1]); y = Number(r[3]);
    m = MESES.findIndex((x) => r[2].startsWith(x)) + 1;
    if (!m && r[2].startsWith('set')) m = 9;
  }
  if (y < 100) y += 2000;
  if (!(m >= 1 && m <= 12) || y < 2000 || y > 2100) return '';
  const f = new Date(y, m - 1, d);
  if (f.getDate() !== d || f.getMonth() !== m - 1) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** La fecha se juzga por la seguridad de las palabras que la forman, no por manchas cercanas. */
function campoFecha(c) {
  if (!c.leido) return c;
  const ws = c.palabras;
  if (ws) {
    for (let n = 1; n <= ws.length; n++) {
      for (let i = 0; i + n <= ws.length; i++) {
        const parte = ws.slice(i, i + n);
        const iso = leerFecha(parte.map((w) => w.text).join(' '));
        if (!iso) continue;
        const conf = Math.min(...parte.map((w) => w.conf));
        if (conf < CONF_MINIMA) return { valor: '', estado: 'pendiente', leido: c.leido };
        return { valor: iso, estado: conf < CONF_SEGURA ? 'revisar' : 'ok', leido: c.leido };
      }
    }
    return { valor: '', estado: 'pendiente', leido: c.leido };
  }
  const iso = leerFecha(c.leido);
  if (!iso || c.estado === 'pendiente') return { valor: '', estado: 'pendiente', leido: c.leido };
  return { ...c, valor: iso };
}

// ---------- Tabla ----------

const RE_TALLA = /^(\d{1,2}|xxs|xs|s|m|l|xl|xxl|xxxl|[2-5]xl|xch|ch|md|med|g|gd|xg|xxg|eg|eeg|ut|uni|unitalla)$/i;
const esTalla = (t) => RE_TALLA.test(String(t).replace(/\.$/, ''));
const COLUMNAS = { tela: ['tela', 'telas'], color: ['color', 'colores'], tallas: ['talla', 'tallas'], total: ['total', 'totales'], cliente: ['cliente', 'clientes'] };

function columnasDe(ws) {
  const col = {};
  for (const w of ws) for (const [k, vs] of Object.entries(COLUMNAS)) if (!col[k] && vs.some((v) => parecida(w.text, v))) col[k] = w;
  return col;
}

/** Separa las palabras de un renglón en bloques cuando hay un hueco grande (celdas distintas). */
function bloques(ws, h) {
  const out = [];
  for (const w of ws) {
    const b = out[out.length - 1];
    if (b && w.x0 - b[b.length - 1].x1 < h * 1.25) b.push(w); else out.push([w]);
  }
  return out;
}

function cantidad(ws) {
  if (!ws.length) return null;
  const texto = ws.map((w) => w.text).join('').replace(/[.,]$/, '');
  const conf = Math.min(...ws.map((w) => w.conf));
  if (!/^\d{1,4}$/.test(texto) || conf < CONF_MINIMA) return { piezas: 0, estado: 'pendiente', leido: texto };
  return { piezas: Number(texto), estado: conf < CONF_SEGURA ? 'revisar' : 'ok', leido: texto };
}

/** «CH-3 M:4 G(2)» cuando las tallas vienen escritas dentro de una sola columna. */
export function tallasEnLinea(texto) {
  const out = [];
  const re = /(?:^|[\s,;/|])(xxl|xl|xs|xch|ch|md|med|xg|eg|ut|uni|s|m|l|g|\d{1,2})\s*(?:[-:=(x×*]\s*)(\d{1,4})\)?/gi;
  let r;
  while ((r = re.exec(String(texto)))) out.push({ talla: r[1].toUpperCase(), piezas: Number(r[2]), estado: 'revisar' });
  return out;
}

function leerTabla(lineas, desde, h) {
  const cab = lineas[desde].ws;
  const col = columnasDe(cab);
  const xIzq = col.color ? cx(col.color) : col.tela ? col.tela.x1 : 0;
  const xDerTallas = col.total ? col.total.x0 : Infinity;

  // Encabezado de tallas: en la misma línea o en la siguiente.
  let tallas = cab.filter((w) => esTalla(w.text) && w.x0 > xIzq && w.x1 < xDerTallas);
  let inicio = desde + 1;
  for (let k = desde + 1; k <= desde + 2 && k < lineas.length && tallas.length < 2; k++) {
    const ws = lineas[k].ws;
    const cand = ws.filter((w) => esTalla(w.text) && w.x0 > xIzq && w.x1 <= xDerTallas + h * 2);
    const otros = ws.filter((w) => !cand.includes(w) && !Object.values(COLUMNAS).flat().some((v) => parecida(w.text, v)));
    if (cand.length >= 2 && otros.length === 0) { tallas = cand; inicio = k + 1; break; }
  }
  tallas.sort((a, b) => a.x0 - b.x0);
  const conColumnas = tallas.length >= 1;

  let paso = Infinity;
  for (let i = 1; i < tallas.length; i++) paso = Math.min(paso, cx(tallas[i]) - cx(tallas[i - 1]));
  if (!Number.isFinite(paso)) paso = h * 4;

  let iniTallas, finTallas;
  if (conColumnas) {
    iniTallas = cx(tallas[0]) - paso * 0.55;
    finTallas = cx(tallas[tallas.length - 1]) + paso * 0.55;
  } else {
    const t = col.tallas;
    iniTallas = t ? (col.color ? (col.color.x1 + t.x0) / 2 : t.x0 - h) : xDerTallas;
    finTallas = col.total ? (t ? (t.x1 + col.total.x0) / 2 : col.total.x0 - h) : Infinity;
  }
  const iniCliente = col.cliente
    ? (col.total ? col.total.x1 + Math.max(0, col.cliente.x0 - col.total.x1) * 0.3 : Math.max(finTallas, col.cliente.x0 - h * 3))
    : Infinity;
  const corteTelaColor = col.color ? (col.tela ? Math.min((cx(col.tela) + cx(col.color)) / 2 + (cx(col.color) - cx(col.tela)) * 0.12, col.color.x0 - h * 0.3) : col.color.x0 - h) : Infinity;

  const renglones = [];
  let totalHoja = null;
  let vacias = 0;
  for (let i = inicio; i < lineas.length; i++) {
    const ws = lineas[i].ws;
    const prim = base(ws[0]?.text);
    if (/^(observacion|observaciones|notas|firma|autoriz|recibio|entrego)/.test(prim)) break;
    const texto = ws.filter((w) => cx(w) < iniTallas);
    const zona = ws.filter((w) => cx(w) >= iniTallas && cx(w) < finTallas);
    const zTotal = ws.filter((w) => cx(w) >= finTallas && cx(w) < iniCliente);
    // en el borde derecho de la foto suelen aparecer letras sueltas que no son texto
    const zCliente = bloques(ws.filter((w) => cx(w) >= iniCliente), h).filter((b, k) => k === 0 || b.some((w) => w.text.length >= 3 || w.conf >= 88)).flat();

    // Renglón de gran total.
    if (ws.some((w) => parecida(w.text, 'total')) && !texto.some((w) => !/total|gran|piezas|pzas/i.test(w.text))) {
      const nums = ws.filter((w) => /^\d{1,5}$/.test(w.text));
      if (nums.length) totalHoja = Number(nums[nums.length - 1].text);
      break;
    }

    let cantidades = [];
    if (conColumnas) {
      cantidades = tallas.map((t) => {
        const aqui = zona.filter((w) => Math.abs(cx(w) - cx(t)) <= paso * 0.55 && tallas.every((o) => o === t || Math.abs(cx(w) - cx(t)) <= Math.abs(cx(w) - cx(o))));
        const c = cantidad(aqui);
        return c ? { talla: t.text.toUpperCase().replace(/\.$/, ''), ...c } : null;
      }).filter(Boolean);
    } else if (zona.length) {
      cantidades = tallasEnLinea(zona.map((w) => w.text).join(' '));
      if (!cantidades.length) cantidades = [{ talla: '', piezas: 0, estado: 'pendiente', leido: zona.map((w) => w.text).join(' ') }];
    }

    let telaWs = [], colorWs = [];
    const bs = bloques(texto, h);
    if (bs.length >= 2) {
      telaWs = bs[0];
      colorWs = bs.slice(1).flat();
    } else if (bs.length === 1) {
      telaWs = bs[0].filter((w) => w.x0 < corteTelaColor);
      colorWs = bs[0].filter((w) => w.x0 >= corteTelaColor);
    }
    const tela = campoDe(telaWs), color = campoDe(colorWs), cliente = campoDe(zCliente);
    const totalCol = cantidad(zTotal);
    const hayNumeros = cantidades.some((c) => c.piezas > 0) || (totalCol && totalCol.piezas > 0);
    if (!hayNumeros && !cantidades.length) {
      // Texto suelto sin cantidades: continuación (por ejemplo un color en dos líneas) o ruido.
      if ((tela.valor || color.valor) && renglones.length < 40 && (ws.every((w) => w.conf >= CONF_SEGURA))) {
        renglones.push(armarRenglon(tela, color, cliente, [], null));
      } else if (++vacias > 6 && renglones.length) break;
      continue;
    }
    vacias = 0;
    renglones.push(armarRenglon(tela, color, cliente, cantidades, totalCol));
  }
  return { renglones, tallas: tallas.map((t) => t.text.toUpperCase().replace(/\.$/, '')), totalHoja };
}

function armarRenglon(tela, color, cliente, cantidades, totalCol) {
  const avisos = [];
  const suma = cantidades.reduce((s, c) => s + c.piezas, 0);
  const totalHoja = totalCol && totalCol.estado !== 'pendiente' ? totalCol.piezas : null;
  if (totalHoja !== null && totalHoja !== suma) avisos.push(`La hoja dice ${totalHoja} y las tallas suman ${suma}.`);
  for (const c of cantidades) if (c.estado === 'pendiente') avisos.push(`No se distingue la cantidad${c.talla ? ` de la talla ${c.talla}` : ''}${c.leido ? ` (leí «${c.leido}»)` : ''}.`);
  if (!tela.valor) avisos.push('Falta confirmar la tela.');
  return { tela, color, cliente, tallas: cantidades, totalHoja, avisos };
}

const esCabeceraTabla = (ws) => Object.keys(columnasDe(ws)).length >= 3 || (!!columnasDe(ws).tela && !!columnasDe(ws).color);

function vacio() {
  const p = () => ({ valor: '', estado: 'pendiente', leido: '' });
  return { campos: { patron: p(), modelo: p(), maquilero: p(), descripcion: p(), fechaEntrega: p() }, renglones: [], tallas: [], totalHoja: null, hayTabla: false };
}

/** Interpreta palabras con posición (OCR sobre la fotografía). */
export function interpretarHoja(palabras) {
  const { lineas, h } = agruparLineas(palabras);
  const res = vacio();
  const iTabla = lineas.findIndex((l) => esCabeceraTabla(l.ws));
  const limite = iTabla >= 0 ? iTabla : lineas.length;

  for (let i = 0; i < limite; i++) {
    const ws = lineas[i].ws;
    const et = buscarEtiquetas(ws);
    et.forEach((e, k) => {
      if (e.campo === 'corte' || res.campos[e.campo]?.leido) return;
      const fin = k + 1 < et.length ? et[k + 1].ini : ws.length;
      let valor = ws.slice(e.ini + e.n, fin);
      if (e.resto) valor = [{ ...ws[e.ini], text: e.resto }, ...valor];
      if (!campoDe(valor).leido && i + 1 < limite && !buscarEtiquetas(lineas[i + 1].ws).length && lineas[i + 1].yc - lineas[i].yc < h * 3) {
        const x0 = ws[e.ini].x0 - h * 2, x1 = k + 1 < et.length ? ws[et[k + 1].ini].x0 - h : Infinity;
        valor = lineas[i + 1].ws.filter((w) => cx(w) >= x0 && cx(w) < x1);
      }
      res.campos[e.campo] = e.campo === 'fechaEntrega' ? { ...campoDe(valor), palabras: valor } : campoDe(valor);
    });
  }
  res.campos.fechaEntrega = campoFecha(res.campos.fechaEntrega);
  if (iTabla >= 0) { Object.assign(res, leerTabla(lineas, iTabla, h)); res.hayTabla = true; }
  return res;
}

// ---------- Texto pegado (por ejemplo desde Google Lens) ----------

const RE_ETIQUETA_TXT = /(patr[oó]n|modelo|(?:no\.?|n[uú]m\.?)\s*(?:de\s*)?corte|maquilero|descripci[oó]n|fecha\s*(?:de\s*)?entrega)\s*[:.\-]?\s*/gi;

/** Texto sin posiciones: lee los campos con etiqueta y, solo cuando las cuentas cuadran, los renglones. */
export function interpretarTexto(texto) {
  const res = vacio();
  const lineas = String(texto || '').split(/\r?\n/).map((l) => l.replace(/[|]+/g, '  ').trim()).filter(Boolean);
  const esTabla = (l) => { const n = normalizar(l); return /\btelas?\b/.test(n) && /\b(colou?r|colores|tallas?|total|clientes?)\b/.test(n); };
  const iTabla = lineas.findIndex(esTabla);
  const limite = iTabla >= 0 ? iTabla : lineas.length;
  const nombre = (t) => { const n = normalizar(t); return n.startsWith('patr') ? 'patron' : n.startsWith('modelo') ? 'modelo' : n.startsWith('maqui') ? 'maquilero' : n.startsWith('descr') ? 'descripcion' : n.startsWith('fecha') ? 'fechaEntrega' : 'corte'; };

  for (let i = 0; i < limite; i++) {
    const ms = [...lineas[i].matchAll(RE_ETIQUETA_TXT)];
    ms.forEach((mm, k) => {
      const campo = nombre(mm[1]);
      if (campo === 'corte' || res.campos[campo].valor) return;
      let v = lineas[i].slice(mm.index + mm[0].length, k + 1 < ms.length ? ms[k + 1].index : undefined).replace(/_{2,}/g, '').trim();
      if (!v && i + 1 < limite && !new RegExp(RE_ETIQUETA_TXT.source, 'i').test(lineas[i + 1])) v = lineas[i + 1];
      if (v) res.campos[campo] = { valor: v, estado: 'revisar', leido: v };
    });
  }
  res.campos.fechaEntrega = campoFecha(res.campos.fechaEntrega);
  if (iTabla < 0) return res;
  res.hayTabla = true;

  const toks = (l) => l.split(/[\s]+/).filter(Boolean);
  let tallas = toks(lineas[iTabla]).filter(esTalla);
  let inicio = iTabla + 1;
  if (tallas.length < 2 && lineas[inicio] && toks(lineas[inicio]).length >= 2 && toks(lineas[inicio]).every(esTalla)) { tallas = toks(lineas[inicio]); inicio++; }
  res.tallas = tallas.map((t) => t.toUpperCase());

  for (let i = inicio; i < lineas.length; i++) {
    const l = lineas[i];
    if (/^(observaci|notas|firma)/i.test(l)) break;
    if (/^(gran\s+)?total\b/i.test(l)) { const n = l.match(/\d+/g); if (n) res.totalHoja = Number(n[n.length - 1]); break; }
    const ts = toks(l);
    const ini = ts.findIndex((t) => /^\d+$/.test(t));
    if (ini < 0) continue;
    let fin = ini;
    while (fin < ts.length && /^\d+$/.test(ts[fin])) fin++;
    const nums = ts.slice(ini, fin).map(Number);
    const antes = ts.slice(0, ini).join(' '), despues = ts.slice(fin).join(' ');
    const partes = l.split(/\s{2,}/);
    let tela = antes, color = '';
    if (partes.length >= 2 && antes.replace(/\s+/g, ' ').startsWith(partes[0])) { tela = partes[0]; color = antes.slice(partes[0].length).trim(); }
    let cantidades = [], totalCol = null;
    const n = res.tallas.length;
    if (n && (nums.length === n || (nums.length === n + 1 && nums.slice(0, n).reduce((a, b) => a + b, 0) === nums[n]))) {
      cantidades = res.tallas.map((t, k) => ({ talla: t, piezas: nums[k], estado: 'revisar' }));
      if (nums.length > n) totalCol = { piezas: nums[n], estado: 'revisar' };
    } else {
      cantidades = [{ talla: '', piezas: 0, estado: 'pendiente', leido: nums.join(' ') }];
    }
    const c = (v) => ({ valor: v, estado: v ? 'revisar' : 'pendiente', leido: v });
    res.renglones.push(armarRenglon(c(tela), c(color), c(despues), cantidades, totalCol));
  }
  return res;
}

/** Pasa el resultado del OCR a los datos del formulario. Las tallas sin cantidad legible quedan en 0. */
export function aDatosPedido(res) {
  const c = res.campos;
  return {
    patron: c.patron.valor, modelo: c.modelo.valor, maquilero: c.maquilero.valor, descripcion: c.descripcion.valor, fechaEntrega: c.fechaEntrega.valor,
    tallas: res.tallas,
    renglones: res.renglones.map((r) => ({
      tela: r.tela.valor, color: r.color.valor, tono: '', cliente: r.cliente.valor,
      tallas: r.tallas.filter((t) => t.talla).map((t) => ({ talla: t.talla, piezas: t.piezas, estado: t.estado })),
      estados: { tela: r.tela.estado, color: r.color.estado, cliente: r.cliente.leido ? r.cliente.estado : 'ok' },
      avisos: r.avisos,
    })),
    estados: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.estado])),
    leidos: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.leido])),
    totalHoja: res.totalHoja,
  };
}
