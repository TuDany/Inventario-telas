// ajustes.js — Menú, movimientos, reportes, ajustes y ayuda («qué funciona y qué falta»).
// Los respaldos viven en respaldo.js; el panel de inicio en inicio.js.

import * as L from './logica.js';
import * as D from './db.js';
import { E, recargar, pedidoPorId } from './estado.js';
import { $, $$, esc, ico, fecha, toast, dialogo, confirmar, aviso, ocupado, campo, val } from './ui.js';
import { ruta, irA, refrescar } from './nucleo.js';
import { filaMovimiento, tarjetaRollo } from './inventario.js';
import { crearXlsx, crearCsv, tablasExportables, descargar, sello } from './exportar.js';
import { cargarDemo } from './demo.js';
import { baseUrl } from './etiquetas.js';
import { puedeInstalar, yaInstalada, instalar } from './instalar.js';
import { megas } from './respaldo.js';

const dm = (n) => L.formatoM(n);

// =====================================================================
// Menú: los diez módulos
// =====================================================================

const MODULOS = [
  ['#/', 'inicio', 'Inicio'],
  ['#/inventario', 'rollo', 'Inventario'],
  ['#/registrar', 'mas2', 'Registrar rollo'],
  ['#/escanear', 'qr', 'Escanear QR'],
  ['#/pedidos', 'pedidos', 'Pedidos'],
  ['#/trazos', 'trazo', 'Trazos'],
  ['#/muestras', 'muestra', 'Muestras'],
  ['#/movimientos', 'mover', 'Movimientos'],
  ['#/reportes', 'reportes', 'Reportes'],
  ['#/respaldos', 'escudo', 'Respaldos'],
];

ruta('/mas', 'mas', async () => ({
  titulo: 'Menú',
  html: `<div class="casillas dos menu-modulos">${MODULOS.map(([href, icono, txt]) => `<a class="casilla accion${txt === 'Respaldos' ? ' principal' : ''}" href="${href}">${ico(icono)}<span>${txt}</span></a>`).join('')}</div>
    <div class="casillas tres menu-modulos menu-extra">
      <a class="casilla accion chica" href="#/etiquetas">${ico('imprimir')}<span>Etiquetas</span></a>
      <a class="casilla accion chica" href="#/config">${ico('ajustes')}<span>Ajustes</span></a>
      <a class="casilla accion chica" href="#/acerca">${ico('ayuda')}<span>Ayuda</span></a>
    </div>
    <p class="chico-txt" style="text-align:center;margin-top:16px">Versión ${esc(D.APP_VERSION)}</p>`,
}));

// =====================================================================
// Movimientos
// =====================================================================

const fm = { texto: '', tipo: 'todos', limite: 100 };

function listaMovs() {
  const tokens = L.normalizar(fm.texto).split(' ').filter(Boolean);
  const todos = [...E.movimientos].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || b.id - a.id)
    .filter((x) => fm.tipo === 'todos' || x.tipo === fm.tipo)
    .filter((x) => { const h = L.normalizar([x.rolloId, x.motivo, x.observaciones, pedidoPorId(x.pedidoId)?.folio, x.ubicacionNueva, x.ubicacionAnterior, L.TIPOS_MOV[x.tipo]].join(' ')); return tokens.every((t) => h.includes(t)); });
  if (!todos.length) return `<div class="panel vacio"><p>No hay movimientos con ese filtro.</p></div>`;
  const ver = todos.slice(0, fm.limite);
  return `<p class="chico-txt" style="margin:0 2px 8px">${todos.length} movimientos</p><div class="panel historial">${ver.map((x) => filaMovimiento(x, { mostrarRollo: true })).join('')}</div>${todos.length > ver.length ? `<button class="btn sec ancho" id="mas-movs" style="margin-top:10px">Ver más</button>` : ''}`;
}

ruta('/movimientos', 'mas', async () => {
  const tipos = [['todos', 'Todos'], ...Object.entries(L.TIPOS_MOV).filter(([k]) => k !== 'entrega_corte' || E.movimientos.some((x) => x.tipo === k))];
  return {
    titulo: 'Movimientos', atras: '#/mas',
    html: `<div class="buscador"><div class="campo-busca">${ico('buscar')}<input id="buscar" type="search" placeholder="Rollo, folio o motivo" value="${esc(fm.texto)}" autocomplete="off"></div>
      <div class="chips chips-linea">${tipos.map(([id, t]) => `<button type="button" class="chip ${fm.tipo === id ? 'activo' : ''}" data-tipo="${id}">${esc(t)}</button>`).join('')}</div></div><div id="lista-movs">${listaMovs()}</div>
      <p class="chico-txt" style="margin-top:12px">Solo se registran aquí los movimientos de tela. Las entregas a corte y los faltantes están en cada pedido.</p>`,
    despues: (raiz) => {
      const rep = () => { $('#lista-movs', raiz).innerHTML = listaMovs(); };
      $('#buscar', raiz).addEventListener('input', (e) => { fm.texto = e.target.value; fm.limite = 100; rep(); });
      raiz.addEventListener('click', (e) => {
        const t = e.target.closest('[data-tipo]');
        if (t) { fm.tipo = t.dataset.tipo; fm.limite = 100; $$('[data-tipo]', raiz).forEach((x) => x.classList.toggle('activo', x === t)); rep(); }
        if (e.target.closest('#mas-movs')) { fm.limite += 100; rep(); }
      });
    },
  };
});

// =====================================================================
// Reportes
// =====================================================================

async function bajarExcel() {
  descargar(`telas_${sello()}.xlsx`, crearXlsx(tablasExportables(E).map(({ nombre, columnas, filas }) => ({ nombre, columnas, filas }))));
  toast('Excel descargado');
}

ruta('/reportes', 'mas', async () => {
  const activos = E.rollos.filter((r) => r.estado === 'activo');
  const porTela = new Map();
  for (const r of activos) {
    const k = `${r.tipoMaterial}|${L.normalizar(r.nombre)}`;
    const t = E.mapaTot.get(r.codigo) || { fCm: 0, rCm: 0 };
    const g = porTela.get(k) || { nombre: r.nombre, material: r.tipoMaterial, rollos: 0, f: 0, r: 0 };
    g.rollos += 1; g.f += t.fCm; g.r += t.rCm; porTela.set(k, g);
  }
  const filas = [...porTela.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const problemas = L.verificarIntegridad({ rollos: E.rollos, movimientos: E.movimientos, reservas: E.reservas });
  const pocos = L.resumenInicio({ rollos: E.rollos, mapaTot: E.mapaTot, pedidos: E.pedidos, umbralPocoM: E.config.umbralPocoM }).pocos;
  const conTrazos = E.pedidos.filter((p) => E.trazos.some((t) => t.pedidoId === p.id));
  const consumoRows = conTrazos.map((p) => {
    const tz = E.trazos.filter((t) => t.pedidoId === p.id);
    const est = tz.reduce((s, t) => s + L.aCm(L.consumoTrazo(t)), 0) / 100;
    const rs = E.reservas.filter((r) => r.pedidoId === p.id && r.estado !== 'liberada');
    const res = rs.filter((r) => r.estado !== 'consumida').reduce((s, r) => s + L.aCm(r.metros), 0) / 100;
    const real = rs.filter((r) => r.estado === 'consumida').reduce((s, r) => s + L.aCm(r.metrosReales), 0) / 100;
    return { p, est, res, real, hayReal: rs.some((r) => r.estado === 'consumida') };
  });
  const abiertos = E.faltantes.filter((f) => f.estado === 'abierto').sort((a, b) => a.fecha.localeCompare(b.fecha));
  const resueltos = E.faltantes.length - abiertos.length;
  const tablas = tablasExportables(E);
  const fila = (x) => `<div class="alerta a-${x.nivel === 'error' ? 'peligro' : 'aviso'}">${ico('alerta')}<div><strong>${x.nivel === 'error' ? 'Error' : 'Aviso'}</strong><span>${esc(x.mensaje)}</span></div></div>`;

  const html = `
    <div class="seccion" style="margin-top:0"><h2>Revisión del inventario</h2>${problemas.length ? problemas.map(fila).join('') : `<div class="alerta a-ok">${ico('check')}<div><strong>Todo coherente</strong><span>El historial y los compromisos cuentan la misma historia en los ${E.rollos.length} rollos.</span></div></div>`}
      <p class="chico-txt" style="margin-top:8px">Se comprueba que físico, comprometido y disponible salgan del historial, y que cada compromiso cuente una sola vez.</p></div>
    <div class="seccion"><h2>Metros por tela</h2>${filas.length ? `<div class="panel" style="padding:8px 12px"><table class="tabla-simple"><thead><tr><th>Tela</th><th>Rollos</th><th>Físico</th><th>Disp.</th></tr></thead><tbody>${filas.map((g) => `<tr><td>${esc(g.nombre)}<div class="chico-txt">${esc(L.TIPOS_MATERIAL[g.material] || '')}${g.r ? `, comprometido ${dm(g.r / 100)} m` : ''}</div></td><td>${g.rollos}</td><td>${dm(g.f / 100)}</td><td><b>${dm((g.f - g.r) / 100)}</b></td></tr>`).join('')}</tbody></table></div>` : '<div class="panel vacio"><p>Sin rollos activos.</p></div>'}</div>
    <div class="seccion"><h2>Consumo por pedido</h2>${consumoRows.length ? `<div class="panel" style="padding:8px 12px"><table class="tabla-simple"><thead><tr><th>Pedido</th><th>Estimado</th><th>Comprom.</th><th>Real</th></tr></thead><tbody>${consumoRows.map((x) => `<tr><td><a href="#/pedido/${x.p.id}">${esc(x.p.folio)}</a></td><td>${dm(x.est)}</td><td>${dm(x.res)}</td><td>${x.hayReal ? `<b>${dm(x.real)}</b>` : '—'}</td></tr>`).join('')}</tbody></table></div><p class="chico-txt" style="margin-top:6px">Metros. «Real» es lo que registraste y confirmaste después del corte.</p>` : '<div class="panel vacio"><p>Aún no hay trazos.</p></div>'}</div>
    <div class="seccion"><h2>Faltantes abiertos</h2>${abiertos.length ? `<div class="panel" style="padding:8px 12px"><table class="tabla-simple"><thead><tr><th>Pedido</th><th>Falta</th><th>Desde</th></tr></thead><tbody>${abiertos.map((f) => `<tr><td><a href="#/pedido/${f.pedidoId}">${esc(f.folio || pedidoPorId(f.pedidoId)?.folio || '')}</a></td><td>${esc([f.material || f.descripcion, f.color, f.tono].filter(Boolean).join(' '))}${f.metros ? `<div class="chico-txt">${dm(f.metros)} m</div>` : ''}</td><td>${fecha(f.fecha)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="panel vacio"><p>Sin faltantes abiertos.</p></div>'}${resueltos ? `<p class="chico-txt" style="margin-top:6px">${resueltos} faltante(s) ya resuelto(s), con su historial en cada pedido.</p>` : ''}</div>
    <div class="seccion"><h2>Poca tela (${dm(E.config.umbralPocoM)} m o menos)</h2>${pocos.length ? `<div class="lista">${pocos.map((x) => tarjetaRollo(x.rollo)).join('')}</div>` : '<div class="panel vacio"><p>Ningún rollo con poca tela.</p></div>'}</div>
    <div class="seccion"><h2>Descargar tablas</h2><div class="panel pila">
      <button class="btn ancho" id="b-xlsx">${ico('bajar')}Excel con todas las tablas</button>
      <div class="chips">${tablas.map((t) => `<button type="button" class="chip" data-csv="${t.id}">${esc(t.nombre)}</button>`).join('')}</div>
      <p class="chico-txt">Sirve para consultar o imprimir. Para recuperar datos usa el respaldo en «Respaldos», no el Excel.</p></div></div>`;
  return { titulo: 'Reportes', atras: '#/mas', html, despues: (raiz) => {
    $('#b-xlsx', raiz).addEventListener('click', (e) => ocupado(e.currentTarget, bajarExcel));
    raiz.addEventListener('click', (e) => {
      const b = e.target.closest('[data-csv]'); if (!b) return;
      const t = tablas.find((x) => x.id === b.dataset.csv);
      descargar(`${t.id}_${sello()}.csv`, crearCsv(t.columnas, t.filas)); toast('CSV descargado');
    });
  } };
});

// =====================================================================
// Ajustes
// =====================================================================

ruta('/config', 'mas', async () => {
  const cfg = E.config;
  const demos = E.rollos.filter((r) => r.esDemo).length + E.pedidos.filter((p) => p.esDemo).length;
  const html = `
    <a class="casilla accion ancho-total" href="#/respaldos" style="margin-bottom:12px">${ico('escudo')}<span>Respaldos y restaurar</span></a>
    <div class="panel pila seccion" style="margin-top:0"><h2 class="tit">Ubicaciones</h2>
      <div class="pila-chica">${E.ubicaciones.length ? [...E.ubicaciones].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true })).map((u) => {
        const n = E.rollos.filter((r) => r.estado === 'activo' && L.normalizar(r.ubicacion) === L.normalizar(u.nombre)).length;
        return `<div class="fila" style="justify-content:space-between;opacity:${u.activa === false ? '.55' : '1'}"><div><b>${esc(u.nombre)}</b><div class="chico-txt">${n} ${n === 1 ? 'rollo' : 'rollos'}${u.activa === false ? ', oculta en las listas' : ''}</div></div><button class="btn sec chico" data-ubic="${esc(u.nombre)}" data-activa="${u.activa === false}">${u.activa === false ? 'Mostrar' : 'Ocultar'}</button></div>`;
      }).join('') : '<p class="sub">Todavía no hay ubicaciones. Se crean al registrar rollos o aquí abajo.</p>'}</div>
      <div class="con-unidad" style="grid-template-columns:1fr auto">${campo({ id: 'nueva-ubic', etiqueta: 'Agregar ubicación', extra: 'placeholder="Rack C, nivel 1"' })}<button class="btn" id="b-ubic">Agregar</button></div>
      <p class="chico-txt">Ocultar una ubicación no borra su historial.</p></div>
    <div class="panel seccion"><h2 class="tit" style="margin-bottom:12px">Preferencias</h2><form class="formulario" id="form-pref" novalidate>
      <div class="dos-col">${campo({ id: 'umbral', etiqueta: 'Poca tela (m o menos)', tipo: 'decimal', valor: String(cfg.umbralPocoM) })}${campo({ id: 'dias', etiqueta: 'Avisar entregas (días antes)', tipo: 'number', valor: cfg.diasAlerta, extra: 'min="0" inputmode="numeric"' })}</div>
      <div class="dos-col">${campo({ id: 'prefijo', etiqueta: 'Prefijo de rollos', valor: cfg.prefijo, ayuda: 'Solo afecta rollos nuevos.' })}${campo({ id: 'recibe', etiqueta: 'Quién recibe (por defecto)', valor: cfg.recibioPorDefecto })}</div>
      ${campo({ id: 'url', etiqueta: 'Dirección dentro de los QR', valor: cfg.urlBase, extra: `placeholder="${esc(baseUrl({}))}"`, ayuda: 'Déjala vacía: se usa la dirección actual de la app. Los QR ya impresos no cambian si la modificas; el escáner de esta app los lee aunque la dirección sea otra.' })}
      <button class="btn ancho" type="submit">Guardar preferencias</button></form></div>
    <div class="panel pila seccion"><h2 class="tit">Instalar en el teléfono</h2>
      ${yaInstalada() ? `<div class="alerta a-ok">${ico('check')}<div><strong>La app ya está instalada</strong></div></div>` : puedeInstalar() ? `<button class="btn ancho" id="b-instalar">Agregar a la pantalla de inicio</button>` : `<p class="sub">En Chrome toca los tres puntos (⋮) y elige <b>Instalar aplicación</b> o <b>Agregar a la pantalla de inicio</b>.</p>`}</div>
    <div class="panel pila seccion"><h2 class="tit">Datos de prueba</h2>
      <p class="sub">5 rollos y 2 pedidos <b>ficticios</b> (códigos DEMO y folios DEMO-COR) para probar. Se marcan con «Prueba», no gastan tus folios reales y se borran sin tocar tus datos.</p>
      <button class="btn sec ancho" id="b-demo">Cargar datos de prueba</button>${demos ? `<button class="btn peligro-suave ancho" id="b-demo-borrar">Borrar los datos de prueba</button>` : ''}</div>
    <div class="panel pila seccion"><h2 class="tit" style="color:var(--peligro)">Zona de peligro</h2>
      <p class="sub">Borra todo lo guardado en este teléfono: rollos, pedidos, muestras, fotos. Los folios y códigos ya usados no se reutilizan. Haz un respaldo antes.</p>
      <button class="btn peligro-suave ancho" id="b-todo">Borrar todos los datos…</button></div>
    <p class="chico-txt" style="text-align:center;margin-top:16px">Versión ${esc(D.APP_VERSION)}. <a href="#/acerca">Ayuda: qué funciona y qué falta</a></p>`;

  return { titulo: 'Ajustes', atras: '#/mas', html, despues: (raiz) => {
    raiz.addEventListener('click', async (e) => {
      const u = e.target.closest('[data-ubic]');
      if (u) { await D.ocultarUbicacion(u.dataset.ubic, u.dataset.activa === 'true'); await refrescar(); }
    });
    $('#b-ubic', raiz).addEventListener('click', (e) => ocupado(e.currentTarget, async () => {
      const r = await D.agregarUbicacion(val(raiz, 'nueva-ubic'));
      if (!r.ok) { await aviso('No se pudo agregar', r.error); return; }
      toast(`Ubicación «${r.nombre}» agregada`); await refrescar();
    }));
    $('#form-pref', raiz).addEventListener('submit', async (e) => {
      e.preventDefault();
      const umbral = L.leerNumero(val(raiz, 'umbral')), dias = Number(val(raiz, 'dias'));
      if (Number.isNaN(umbral) || umbral < 0 || !(dias >= 0)) { await aviso('Revisa los datos', 'Escribe números válidos en «Poca tela» y en los días de aviso.'); return; }
      await D.guardarConfig({ umbralPocoM: umbral, diasAlerta: Math.round(dias), prefijo: val(raiz, 'prefijo') || 'ROL', recibioPorDefecto: val(raiz, 'recibe'), urlBase: val(raiz, 'url') });
      toast('Preferencias guardadas'); await refrescar();
    });
    $('#b-instalar', raiz)?.addEventListener('click', async () => { await instalar(); await refrescar(); });
    $('#b-demo', raiz).addEventListener('click', (e) => ocupado(e.currentTarget, async () => {
      if (!(await confirmar('Cargar datos de prueba', ['Se agregarán 5 rollos (DEMO-001 a DEMO-005), 2 pedidos y 1 muestra ficticios. No se tocan tus datos reales.'], { aceptar: 'Cargar' }))) return;
      const r = await cargarDemo();
      if (!r.ok) { await aviso('No se pudo cargar', r.error); return; }
      toast('Datos de prueba cargados'); await refrescar();
    }));
    $('#b-demo-borrar', raiz)?.addEventListener('click', (e) => ocupado(e.currentTarget, async () => {
      if (!(await confirmar('Borrar datos de prueba', ['Se borrarán solo los rollos, pedidos, trazos, muestras y movimientos marcados como «Prueba».'], { aceptar: 'Borrar datos de prueba', peligro: true }))) return;
      const r = await D.borrarDatosDemo();
      if (!r.ok) { await aviso('No se borró nada', r.error); return; }
      toast('Datos de prueba borrados'); await refrescar();
    }));
    $('#b-todo', raiz).addEventListener('click', (e) => ocupado(e.currentTarget, async () => {
      const r = await dialogo({
        titulo: 'Borrar todos los datos', peligro: true, aceptar: 'Borrar todo',
        html: `<p>Se borrarán <b>${E.rollos.length}</b> rollos, <b>${E.movimientos.length}</b> movimientos, <b>${E.pedidos.length}</b> pedidos y <b>${E.muestras.length}</b> muestras de este teléfono. No se puede deshacer.</p><p>Para confirmar, escribe <b>BORRAR</b>.</p>${campo({ id: 'conf', etiqueta: 'Confirmación' })}`,
        leer: (el) => (val(el, 'conf').toUpperCase() === 'BORRAR' ? { ok: true, valor: true } : { ok: false, error: 'Escribe la palabra BORRAR para continuar.' }),
      });
      if (!r) return;
      await D.borrarTodo(); await recargar(); toast('Datos borrados'); irA('#/');
    }));
  } };
});

// =====================================================================
// Ayuda: qué funciona y qué falta
// =====================================================================

const LISTO = [
  'Rollos individuales: código único, QR propio, fotos de tela y etiqueta, ubicación con historial, búsqueda por tela, color, tono, proveedor, código y lugar',
  'Metros físicos, comprometidos y disponibles calculados siempre desde el historial (nunca se escriben a mano, nunca se descuentan dos veces)',
  'Pedidos como tu hoja: patrón, modelo, maquilero, descripción, entrega, renglones ilimitados de tela, color, tallas, total y cliente',
  'Captura por foto de la hoja con lectura automática (OCR) que siempre termina en un formulario que revisas; lo que no se distingue queda marcado «por confirmar»',
  'Folio automático COR-AAAA-0001, nunca repetido ni reutilizado, solo después de «Confirmar pedido»; QR estable que abre el expediente; etiqueta con folio y QR',
  'Trazos escritos a mano desde InvesMark: largo × tendidos, varios por pedido, tallas separadas, validación de tela, color, tono, ancho y metros',
  'Comprometer tela para un trazo (con elección de rollos y aviso al mezclar tonos) sin duplicar compromisos',
  'Entrega a corte con QR: cortador, fecha y hora automáticas, observaciones; no registra salida física ni consumo; los metros siguen comprometidos',
  'Consumo real solo manual y confirmado: libera la diferencia si fue menor, registra ajuste si fue mayor',
  'Faltantes múltiples por pedido (con o sin metros), estados «Con faltante» y «Corte incompleto», alerta en Inicio y resolución con fecha, notas y rollos',
  'Finalizar un pedido siempre pide confirmación manual',
  'Muestras: fotos frontal, trasera y extras, ficha técnica con materiales y accesorios sin límite, búsqueda, relación con pedidos confirmada por ti',
  'Foto mejorada (brillo, luz, contraste, nitidez, encuadre, sombras, fondo, manchas) como versión aparte; la original nunca se modifica',
  '«Crear imagen para imprimir»: solo foto(s), MODELO y PATRÓN, tamaño carta, PNG/JPG, guardar en la muestra, volver a editar',
  'Respaldo completo en un .zip con fotos, restauración, copia automática antes de actualizar, Excel y CSV',
  'Funciona sin internet después de la primera apertura y se instala como app desde Chrome',
];
const PENDIENTE = [
  'Modelo generado por IA: está desactivado. Generarlo requiere un servicio externo (casi siempre de pago) y esta app no hace llamadas que puedan cobrar. Puedes importar una imagen que tú generes con una herramienta gratuita y queda marcada como «IA»',
  'Sincronización en la nube entre teléfonos: no existe. Los datos viven solo en este teléfono y se mueven con respaldos',
  'Respaldo automático programado: hoy es manual, con recordatorio en Inicio',
  'Lectura automática de la etiqueta del proveedor al registrar un rollo (OCR): no está en esta beta. La foto de la etiqueta sí se guarda con el rollo; los datos se capturan a mano o con el dictado del teclado del teléfono',
  'Lectura perfecta de escritura a mano: el OCR es gratuito y funciona en el teléfono, pero se equivoca con letra manuscrita o fotos borrosas',
  'Conexión con InvesMark: no existe, los trazos se capturan a mano',
  'Varios usuarios e inicio de sesión (esta beta es para una sola persona)',
  'Impresión directa a impresoras Bluetooth de etiquetas (se imprime desde el diálogo del teléfono o se descarga el PNG)',
];
const LIMITES = [
  ['Lectura de la hoja (OCR)', 'Usa Tesseract.js, gratuito y de código abierto. La foto se procesa en el teléfono, no se envía a ningún servidor. La primera vez descarga el motor y el idioma (necesita internet; después queda guardado). Funciona mejor con letra impresa o de molde, hoja plana y buena luz. Con letra manuscrita puede fallar: por eso siempre se revisa y corrige antes de guardar. Si no lo logra, puedes pegar el texto que te dé Google Lens o capturar a mano.'],
  ['Imagen con modelo por IA', 'No se genera dentro de la app. Se puede importar una imagen hecha fuera y queda etiquetada como generada por IA; nunca sustituye la foto real ni se usa por defecto para imprimir.'],
  ['Mejora de fotos', 'Son ajustes de luz, color, nitidez, encuadre y limpieza hechos en el teléfono. No agregan ni cambian elementos de la prenda.'],
  ['Almacenamiento', 'Todo se guarda en Chrome de este teléfono (IndexedDB). Las fotos se reducen para ocupar poco, pero las originales de muestras se conservan tal cual. Chrome puede borrar datos si limpias «datos de sitios», desinstalas Chrome o falta espacio. El respaldo .zip fuera del teléfono es tu seguridad.'],
];

ruta('/acerca', 'mas', async () => {
  const alm = await D.estadoAlmacenamiento();
  const fotos = await D.resumenFotos();
  return {
    titulo: 'Ayuda', atras: '#/mas',
    html: `<div class="pila">
      <div class="panel"><h2 class="tit" style="margin-bottom:10px">Terminado en esta beta</h2><ul class="lista-aviso">${LISTO.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
      <div class="panel"><h2 class="tit" style="margin-bottom:10px">Pendiente o no incluido</h2><ul class="lista-aviso">${PENDIENTE.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
      <div class="panel"><h2 class="tit" style="margin-bottom:10px">Límites que debes conocer</h2>${LIMITES.map(([t, d]) => `<details class="plegable"><summary>${esc(t)}</summary><p class="sub">${esc(d)}</p></details>`).join('')}</div>
      <div class="panel"><h2 class="tit" style="margin-bottom:10px">En este teléfono ahora</h2><div class="casillas tres numeros"><div class="casilla dato-num"><b>${fotos.cantidad}</b><span>fotos</span></div><div class="casilla dato-num"><b>${megas(alm.usado ?? fotos.bytes)}</b><span>en uso</span></div><div class="casilla dato-num"><b>${alm.persistente ? 'Sí' : 'No'}</b><span>protegido</span></div></div></div>
      <p class="chico-txt" style="text-align:center">Versión ${esc(D.APP_VERSION)}</p></div>`,
  };
});
