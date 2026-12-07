// exportar.js — Archivos de salida: Excel (.xlsx), CSV y descarga/compartir.
// Sin librerías: el .xlsx se arma a mano (un .zip con XML) y se validó con openpyxl y LibreOffice.

import * as L from './logica.js';

// ---------- ZIP sin compresión ----------

const TABLA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLA_CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function crearZip(archivos) {
  const enc = new TextEncoder();
  const d = new Date();
  const hora = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const fecha = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const locales = [], centrales = [];
  let offset = 0;
  for (const a of archivos) {
    const nombre = enc.encode(a.nombre);
    const datos = typeof a.datos === 'string' ? enc.encode(a.datos) : a.datos;
    const crc = crc32(datos);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, hora, true); lh.setUint16(12, fecha, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, datos.length, true); lh.setUint32(22, datos.length, true); lh.setUint16(26, nombre.length, true); lh.setUint16(28, 0, true);
    locales.push(new Uint8Array(lh.buffer), nombre, datos);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, hora, true); ch.setUint16(14, fecha, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, datos.length, true); ch.setUint32(24, datos.length, true); ch.setUint16(28, nombre.length, true);
    ch.setUint32(42, offset, true);
    centrales.push(new Uint8Array(ch.buffer), nombre);
    offset += 30 + nombre.length + datos.length;
  }
  const tamCentral = centrales.reduce((s, x) => s + x.length, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, archivos.length, true); fin.setUint16(10, archivos.length, true);
  fin.setUint32(12, tamCentral, true); fin.setUint32(16, offset, true);
  return new Blob([...locales, ...centrales, new Uint8Array(fin.buffer)], { type: 'application/zip' });
}

// ---------- XLSX ----------

const escXml = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function letraColumna(i) {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function hojaXml(columnas, filas) {
  const anchos = columnas.map((c, i) => {
    let max = String(c).length;
    for (const f of filas.slice(0, 300)) max = Math.max(max, String(f[i] ?? '').length);
    return Math.min(48, Math.max(8, max + 2));
  });
  const celda = (v, r, c, estilo) => {
    const ref = `${letraColumna(c)}${r}`;
    if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${estilo ? ` s="${estilo}"` : ''}><v>${v}</v></c>`;
    if (v === null || v === undefined || v === '') return '';
    return `<c r="${ref}" t="inlineStr"${estilo ? ` s="${estilo}"` : ''}><is><t xml:space="preserve">${escXml(v)}</t></is></c>`;
  };
  let xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">';
  xml += '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
  xml += '<cols>' + anchos.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols><sheetData>';
  xml += '<row r="1">' + columnas.map((c, i) => celda(String(c), 1, i, 1)).join('') + '</row>';
  filas.forEach((f, ri) => { xml += `<row r="${ri + 2}">` + f.map((v, ci) => celda(v, ri + 2, ci, 0)).join('') + '</row>'; });
  return xml + '</sheetData></worksheet>';
}

/** tablas: [{ nombre, columnas: [...], filas: [[...]] }] → Blob .xlsx */
export function crearXlsx(tablas) {
  const nombres = tablas.map((t) => String(t.nombre).replace(/[\[\]:*?/\\]/g, ' ').slice(0, 31));
  const ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + tablas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>';
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  const wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
    + nombres.map((n, i) => `<sheet name="${escXml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>';
  const wbRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + tablas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
    + `<Relationship Id="rId${tablas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  const estilos = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  const archivos = [
    { nombre: '[Content_Types].xml', datos: ct },
    { nombre: '_rels/.rels', datos: rels },
    { nombre: 'xl/workbook.xml', datos: wb },
    { nombre: 'xl/_rels/workbook.xml.rels', datos: wbRels },
    { nombre: 'xl/styles.xml', datos: estilos },
    ...tablas.map((t, i) => ({ nombre: `xl/worksheets/sheet${i + 1}.xml`, datos: hojaXml(t.columnas, t.filas) })),
  ];
  const zip = crearZip(archivos);
  return new Blob([zip], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ---------- CSV ----------

export function crearCsv(columnas, filas) {
  const q = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lineas = [columnas, ...filas].map((f) => f.map(q).join(','));
  return new Blob(['﻿' + lineas.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
}

// ---------- Tablas de la aplicación ----------

const dt = (iso) => (iso ? String(iso).slice(0, 16).replace('T', ' ') : '');

export function tablasExportables(est) {
  const { rollos, movimientos, reservas, pedidos, trazos, ubicaciones, mapaTot } = est;
  const faltantes = est.faltantes || [], entregas = est.entregas || [], muestras = est.muestras || [];
  const ped = new Map(pedidos.map((p) => [p.id, p]));
  const folio = (id) => ped.get(id)?.folio || ped.get(id)?.numero || '';
  const tallasTxt = (ts) => (ts || []).map((t) => `${t.talla}×${t.piezas}`).join(', ');
  const nombreEstado = (e) => L.ESTADOS_PEDIDO.find((x) => x[0] === e)?.[1] || e;
  const si = (v) => (v ? 'Sí' : '');
  return [
    {
      id: 'rollos', nombre: 'Rollos',
      columnas: ['Código', 'Material', 'Tela', 'Tipo de tela', 'Proveedor', 'Fecha de recepción', 'Recibió', 'Color', 'Tono', 'Ancho (cm)', 'Metros iniciales', 'Metros físicos', 'Metros comprometidos', 'Metros disponibles', 'Estampado', 'Color de fondo', 'Ubicación', 'Estado', 'Observaciones', 'Datos de prueba'],
      filas: rollos.map((r) => { const t = L.totalesDe(mapaTot, r.codigo); return [r.codigo, L.TIPOS_MATERIAL[r.tipoMaterial] || r.tipoMaterial, r.nombre, r.tipoTela, r.proveedor, r.fechaRecepcion, r.recibio, r.color, r.tono, r.anchoCm, r.metrosIniciales, t.fisico, t.reservado, t.disponible, r.estampado, r.colorFondo, r.ubicacion, r.estado === 'baja' ? 'Baja' : 'Activo', r.observaciones, si(r.esDemo)]; }),
    },
    {
      id: 'movimientos', nombre: 'Movimientos',
      columnas: ['ID', 'Fecha', 'Tipo', 'Rollo', 'Metros', 'Cambio en físico', 'Cambio en comprometido', 'Pedido', 'Motivo', 'Observaciones', 'Ubicación anterior', 'Ubicación nueva', 'Datos de prueba'],
      filas: movimientos.map((m) => [m.id, dt(m.fecha), L.TIPOS_MOV[m.tipo] || m.tipo, m.rolloId, m.metros, m.deltaFisico, m.deltaReservado, folio(m.pedidoId), m.motivo, m.observaciones, m.ubicacionAnterior, m.ubicacionNueva, si(m.esDemo)]),
    },
    {
      id: 'compromisos', nombre: 'Compromisos',
      columnas: ['ID', 'Rollo', 'Pedido', 'Metros comprometidos', 'Estado', 'Metros reales usados', 'Fecha', 'Consumo registrado', 'Datos de prueba'],
      filas: reservas.map((r) => [r.id, r.rolloId, folio(r.pedidoId), r.metros, L.ESTADOS_RESERVA[r.estado] || r.estado, r.metrosReales ?? '', dt(r.fecha), dt(r.fechaConsumo), si(r.esDemo)]),
    },
    {
      id: 'pedidos', nombre: 'Pedidos',
      columnas: ['Folio', 'Patrón', 'Modelo', 'Maquilero', 'Descripción', 'Fecha de recepción', 'Fecha de entrega', 'Prioridad', 'Estado', 'Tallas y piezas', 'Piezas totales', 'Muestras relacionadas', 'Datos por confirmar', 'Observaciones', 'Datos de prueba'],
      filas: pedidos.map((p) => [p.folio || p.numero, p.patron, p.modelo, p.maquilero, p.descripcion, p.fechaRecepcion, p.fechaEntrega, L.PRIORIDADES.find((x) => x[0] === p.prioridad)?.[1], nombreEstado(p.estado), tallasTxt(p.tallas), L.totalPedido(p), (p.muestraIds || []).map((i) => muestras.find((x) => x.id === i)).filter(Boolean).map((x) => [x.modelo, x.patron].filter(Boolean).join(' / ')).join('; '), (p.porConfirmar || []).join('; '), p.observaciones, si(p.esDemo)]),
    },
    {
      id: 'renglones', nombre: 'Renglones de pedidos',
      columnas: ['Folio', 'Tela', 'Color', 'Tono', 'Cliente', 'Tallas y piezas', 'Total'],
      filas: pedidos.flatMap((p) => (p.renglones || []).map((r) => [p.folio || p.numero, r.tela, r.color, r.tono, r.cliente, tallasTxt(r.tallas), L.totalRenglon(r)])),
    },
    {
      id: 'materiales', nombre: 'Forros y auxiliares',
      columnas: ['Folio', 'Tipo', 'Material', 'Color', 'Tono'],
      filas: pedidos.flatMap((p) => (p.materiales || []).map((m) => [p.folio || p.numero, L.TIPOS_MATERIAL[m.tipo] || m.tipo, m.tela, m.color, m.tono])),
    },
    {
      id: 'trazos', nombre: 'Trazos',
      columnas: ['ID', 'Folio', 'Modelo', 'Material', 'Tela', 'Color', 'Tono', 'Ancho del trazo (m)', 'Largo del trazo (m)', 'Tendidos', 'Tallas y piezas', 'Piezas', 'Consumo estimado (m)', 'Comprometido (m)', 'Consumo real (m)', 'Observaciones', 'Datos de prueba'],
      filas: trazos.map((t) => {
        const rs = reservas.filter((r) => r.trazoId === t.id && r.estado !== 'liberada');
        const real = rs.filter((r) => r.estado === 'consumida');
        return [t.id, folio(t.pedidoId), t.modelo, L.TIPOS_MATERIAL[t.material] || t.material, t.telaNombre, t.color, t.tono, t.anchoM, t.largoM, t.tendidos, tallasTxt(t.tallas), L.piezasTotales(t.tallas), L.consumoTrazo(t), L.cubiertoPorReservas(reservas, t.id), real.length ? real.reduce((s, r) => s + L.aCm(r.metrosReales), 0) / 100 : '', t.observaciones, si(t.esDemo)];
      }),
    },
    {
      id: 'entregas', nombre: 'Entregas a corte',
      columnas: ['Folio', 'Cortador', 'Fecha y hora', 'Observaciones', 'Metros que seguían comprometidos', 'Datos de prueba'],
      filas: entregas.map((e) => [e.folio || folio(e.pedidoId), e.cortador, dt(e.fecha), e.observaciones, (e.comprometidos || []).reduce((s, c) => s + L.aCm(c.metros), 0) / 100, si(e.esDemo)]),
    },
    {
      id: 'faltantes', nombre: 'Faltantes',
      columnas: ['Folio', 'Fecha y hora', 'Material', 'Tela', 'Color', 'Tono', 'Forro', 'Metros faltantes', 'Rollo relacionado', 'Descripción', 'Estado', 'Cómo se resolvió', 'Fecha de resolución', 'Observaciones de la resolución', 'Rollos involucrados', 'Datos de prueba'],
      filas: faltantes.map((f) => [f.folio || folio(f.pedidoId), dt(f.fecha), f.material, f.tela, f.color, f.tono, f.forro, f.metros ?? '', f.rolloId, f.descripcion, f.estado === 'resuelto' ? 'Resuelto' : 'Abierto', L.SOLUCIONES_FALTANTE.find((x) => x[0] === f.resolucion?.tipo)?.[1] || '', dt(f.resolucion?.fecha), f.resolucion?.observaciones || '', (f.resolucion?.rollos || []).join(', '), si(f.esDemo)]),
    },
    {
      id: 'muestras', nombre: 'Muestras',
      columnas: ['ID', 'Modelo', 'Patrón', 'Nombre', 'Descripción', 'Fecha de registro', 'Tela principal', 'Color', 'Tono', 'Forro', 'Manga', 'Cuello', 'Accesorios', 'Materiales adicionales', 'Obs. de confección', 'Observaciones', 'Fotos', 'Pedidos relacionados', 'Datos de prueba'],
      filas: muestras.map((x) => [x.id, x.modelo, x.patron, x.nombre, x.descripcion, x.fechaRegistro, x.telaPrincipal, x.color, x.tono, x.forro, x.manga, x.cuello, (x.accesorios || []).join('; '), (x.materiales || []).map((m) => [m.nombre, m.detalle].filter(Boolean).join(': ')).join('; '), x.obsConfeccion, x.observaciones, (x.fotos || []).length, pedidos.filter((p) => (p.muestraIds || []).includes(x.id)).map((p) => p.folio).join(', '), si(x.esDemo)]),
    },
    {
      id: 'ubicaciones', nombre: 'Ubicaciones',
      columnas: ['Ubicación', 'Activa', 'Rollos activos'],
      filas: ubicaciones.map((u) => [u.nombre, u.activa === false ? 'No' : 'Sí', rollos.filter((r) => r.estado === 'activo' && L.normalizar(r.ubicacion) === L.normalizar(u.nombre)).length]),
    },
  ];
}

// ---------- Descarga y compartir ----------

export function descargar(nombre, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nombre; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function sello(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

export function puedeCompartirArchivos() {
  try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.json', { type: 'application/json' })] })); } catch { return false; }
}
export async function compartirArchivo(nombre, blob, titulo) {
  const file = new File([blob], nombre, { type: blob.type || 'application/octet-stream' });
  await navigator.share({ files: [file], title: titulo || nombre });
}
