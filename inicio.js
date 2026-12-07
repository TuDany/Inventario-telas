// inicio.js — Panel de inicio: casillas con números grandes, avisos y atajos.

import * as L from './logica.js';
import * as D from './db.js';
import { E } from './estado.js';
import { $, esc, ico, textoDias, ocupado } from './ui.js';
import { ruta, refrescar } from './nucleo.js';
import { filaMovimiento } from './inventario.js';
import { FILTROS } from './pedidos.js';
import { respaldar, descargarCopiaPrevia, diasDesde } from './respaldo.js';

const ordenarMovs = (lista) => [...lista].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || b.id - a.id);
const dm = (n) => L.formatoM(n);

function alerta(tono, icono, titulo, detalle, destino) {
  const tag = destino ? 'a' : 'div';
  return `<${tag} class="alerta a-${tono}" ${destino ? `href="${destino}"` : ''}>${ico(icono)}<div><strong>${esc(titulo)}</strong>${detalle ? `<span>${esc(detalle)}</span>` : ''}</div></${tag}>`;
}

/** Una casilla del panel: número grande, etiqueta corta y color según urgencia. */
function casilla({ n, txt, tono = 'neutro', href = '', unidad = '', icono = '' }) {
  const tag = href ? 'a' : 'div';
  return `<${tag} class="casilla dato-num n-${tono}" ${href ? `href="${href}"` : ''}>${icono ? `<span class="cas-ico">${ico(icono)}</span>` : ''}<b>${n}${unidad ? `<small>${unidad}</small>` : ''}</b><span>${txt}</span></${tag}>`;
}

function informeDeActualizacion() {
  const i = E.informeActualizacion;
  if (!i || i.visto) return '';
  const a = i.antes || {}, d = i.despues || {};
  const par = (clave, txt) => `<div class="casilla dato-num"><b>${d[clave] ?? 0}</b><span>${txt}${a[clave] === d[clave] ? ' ✓' : ` (antes ${a[clave] ?? 0})`}</span></div>`;
  return `<div class="panel seccion informe" id="informe-act">
    <h2 class="tit">${ico('check')}App actualizada</h2>
    <p class="sub">Esto es lo que había antes y lo que hay ahora. ✓ significa que no cambió nada.</p>
    <div class="casillas tres numeros">${par('rollos', 'rollos')}${par('movimientos', 'movimientos')}${par('pedidos', 'pedidos')}${par('trazos', 'trazos')}${par('reservas', 'compromisos')}</div>
    <p class="chico-txt">Metros físicos: <b>${dm(i.metros?.fisico || 0)} m</b> · comprometidos: <b>${dm(i.metros?.comprometido || 0)} m</b>. Debe coincidir con lo que veías antes de actualizar.</p>
    <div class="dos-col"><button type="button" class="btn chico" id="inf-ok">${ico('check')}Entendido</button><button type="button" class="btn sec chico" id="inf-copia">${ico('bajar')}Copia de antes</button></div>
  </div>`;
}

ruta('/', 'inicio', async () => {
  const hay = E.rollos.length > 0 || E.pedidos.length > 0;
  const r = L.resumenInicio({ rollos: E.rollos, mapaTot: E.mapaTot, pedidos: E.pedidos, faltantes: E.faltantes, umbralPocoM: E.config.umbralPocoM, diasAlerta: E.config.diasAlerta });
  const errores = L.verificarIntegridad({ rollos: E.rollos, movimientos: E.movimientos, reservas: E.reservas }).filter((p) => p.nivel === 'error');
  const proximos = E.pedidos.filter(FILTROS.proximos[1]);
  const dr = diasDesde(E.ultimoRespaldo);
  const respaldoTono = dr === null ? (hay ? 'aviso' : 'ok') : dr >= 7 ? 'aviso' : 'ok';
  const textoRespaldo = dr === null ? 'Aún sin respaldo' : dr === 0 ? 'Último respaldo: hoy' : dr === 1 ? 'Último respaldo: ayer' : `Último respaldo: hace ${dr} días`;

  const alertas = [];
  if (errores.length) alertas.push(alerta('peligro', 'alerta', 'El inventario tiene una inconsistencia', `${errores.length} problema(s). Revísalo en Reportes.`, '#/reportes'));
  for (const p of L.ordenarPedidos(r.conFaltante)) alertas.push(alerta('peligro', 'alerta', `${p.folio}: con faltante`, [p.modelo, p.patron].filter(Boolean).join(' · '), `#/pedido/${p.id}`));
  for (const p of r.detenidos) alertas.push(alerta('peligro', 'alerta', `${p.folio}: falta material`, [p.modelo, p.patron].filter(Boolean).join(' · '), `#/pedido/${p.id}`));
  for (const p of L.ordenarPedidos(r.vencidos)) alertas.push(alerta('peligro', 'alerta', `${p.folio}: ${textoDias(p.fechaEntrega).texto.toLowerCase()}`, [p.modelo, p.patron].filter(Boolean).join(' · '), `#/pedido/${p.id}`));
  for (const p of L.ordenarPedidos(r.proximos)) alertas.push(alerta('aviso', 'pedidos', `${p.folio}: ${textoDias(p.fechaEntrega).texto.toLowerCase()}`, [p.modelo, p.patron].filter(Boolean).join(' · '), `#/pedido/${p.id}`));
  for (const x of r.pocos.slice(0, 5)) alertas.push(alerta('aviso', 'rollo', `Poca tela: ${x.rollo.nombre}${x.rollo.color ? ' ' + x.rollo.color : ''}`, `${x.rollo.codigo} · quedan ${dm(x.tot.disponible)} m disponibles`, `#/rollo/${encodeURIComponent(x.rollo.codigo)}`));
  const nMaterial = r.pocos.length + r.detenidos.length;
  const nPorRevisar = E.pedidos.filter((p) => p.estado === 'pendiente_revision').length;
  if (nPorRevisar) alertas.push(alerta('info', 'editar', `${nPorRevisar} pedido(s) con datos por confirmar`, 'Abre el pedido y completa lo marcado.', '#/pedidos?ver=pendientes'));

  const bienvenida = !hay ? `<div class="panel vacio"><h2>Todo vacío</h2><p>Registra tu primer rollo o pedido. Para conocer la app sin tocar tus datos, carga los ficticios.</p><a class="btn ancho" href="#/registrar">${ico('mas2')}Registrar rollo</a><a class="btn sec ancho" href="#/pedido/nuevo">Nuevo pedido</a><a class="btn sec ancho" href="#/config">Cargar datos de prueba</a></div>` : '';

  const html = `
    <button type="button" class="btn-respaldo t-${respaldoTono}" id="b-respaldar">${ico('escudo')}<span><b>Respaldar información</b><small>${textoRespaldo}</small></span></button>
    ${informeDeActualizacion()}
    ${bienvenida}
    <div class="seccion"><h2>Inventario<a href="#/inventario">Ver rollos</a></h2>
      <div class="casillas dos grandes">
        ${casilla({ n: r.totalRollos, txt: 'rollos', href: '#/inventario', icono: 'rollo' })}
        ${casilla({ n: dm(r.fisico), unidad: ' m', txt: 'físicos', href: '#/inventario' })}
        ${casilla({ n: dm(r.reservado), unidad: ' m', txt: 'comprometidos', tono: r.reservado ? 'aviso' : 'neutro', href: '#/inventario' })}
        ${casilla({ n: dm(r.disponible), unidad: ' m', txt: 'disponibles', tono: r.disponible < 0 ? 'peligro' : 'ok', href: '#/inventario' })}
      </div></div>
    <div class="seccion"><h2>Pedidos<a href="#/pedidos">Ver todos</a></h2>
      <div class="casillas tres grandes">
        ${casilla({ n: r.pendientes.length, txt: 'pendientes', href: '#/pedidos?ver=pendientes', icono: 'pedidos' })}
        ${casilla({ n: proximos.length, txt: 'por entregar', tono: r.vencidos.length ? 'peligro' : proximos.length ? 'aviso' : 'neutro', href: '#/pedidos?ver=proximos', icono: 'reloj' })}
        ${casilla({ n: r.listos.length, txt: 'para trazo', tono: r.listos.length ? 'info' : 'neutro', href: '#/pedidos?ver=listos', icono: 'trazo' })}
        ${casilla({ n: r.enCorte.length, txt: 'en corte', tono: r.enCorte.length ? 'ok' : 'neutro', href: '#/pedidos?ver=corte', icono: 'tijeras' })}
        ${casilla({ n: r.conFaltante.length, txt: 'con faltante', tono: r.conFaltante.length ? 'peligro' : 'neutro', href: '#/pedidos?ver=faltantes', icono: 'alerta' })}
        <button type="button" class="casilla dato-num n-${nMaterial ? 'aviso' : 'neutro'}" data-ir="#alertas"><span class="cas-ico">${ico('caja')}</span><b>${nMaterial}</b><span>material</span></button>
      </div></div>
    <div class="seccion"><h2>Atajos</h2>
      <div class="casillas tres acciones-exp">
        <a class="casilla accion principal" href="#/pedido/nuevo">${ico('mas2')}<span>Nuevo pedido</span></a>
        <a class="casilla accion" href="#/registrar">${ico('rollo')}<span>Registrar rollo</span></a>
        <a class="casilla accion" href="#/escanear">${ico('qr')}<span>Escanear QR</span></a>
        <a class="casilla accion" href="#/trazos">${ico('trazo')}<span>Trazos</span></a>
        <a class="casilla accion" href="#/muestras">${ico('muestra')}<span>Muestras</span></a>
        <a class="casilla accion" href="#/mas">${ico('menu')}<span>Menú</span></a>
      </div></div>
    ${hay ? `<div class="seccion" id="alertas"><h2>Requiere atención</h2>${alertas.length ? alertas.join('') : alerta('ok', 'check', 'Todo en orden', 'Sin vencidos, faltantes ni inconsistencias.')}</div>` : ''}
    ${E.movimientos.length ? `<div class="seccion"><h2>Últimos movimientos<a href="#/movimientos">Ver todos</a></h2><div class="panel historial">${ordenarMovs(E.movimientos).slice(0, 6).map((x) => filaMovimiento(x, { mostrarRollo: true })).join('')}</div></div>` : ''}`;

  return {
    titulo: 'Inicio', html,
    despues: (raiz) => {
      $('#b-respaldar', raiz).addEventListener('click', (e) => ocupado(e.currentTarget, async () => { if (await respaldar({ conFotos: true })) await refrescar(); }));
      $('#inf-ok', raiz)?.addEventListener('click', async () => { await D.marcarInformeVisto(); await refrescar(); });
      $('#inf-copia', raiz)?.addEventListener('click', (e) => ocupado(e.currentTarget, descargarCopiaPrevia));
      $('[data-ir="#alertas"]', raiz)?.addEventListener('click', () => $('#alertas', raiz)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    },
  };
});
