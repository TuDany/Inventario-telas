// operaciones.js — Acciones con confirmación que se usan desde varias pantallas.
// Toda la matemática vive en logica.js y todo el guardado en db.js; aquí solo se pregunta y se avisa.

import * as L from './logica.js';
import * as D from './db.js';
import { dialogo, confirmar, correr, m, val, toast, esc, campo, areaTexto, montarDictado } from './ui.js';
import { refrescar } from './nucleo.js';
import { numeroPedido } from './estado.js';

export async function liberarReserva(rs) {
  const ped = numeroPedido(rs.pedidoId);
  const ok = await confirmar(
    'Liberar reserva',
    [`Se liberarán ${m(rs.metros)} del rollo ${rs.rolloId}${ped ? ` (pedido ${ped})` : ''}.`, 'Los metros físicos no cambian: esos metros vuelven a quedar disponibles.'],
    { aceptar: 'Liberar metros' },
  );
  if (!ok) return false;
  const r = await correr(() => D.liberarReserva(rs.id, 'Reserva liberada manualmente'), { exito: `${m(rs.metros)} liberados` });
  if (r.ok) await refrescar();
  return !!r.ok;
}

export async function registrarConsumoReal(rs) {
  const ped = numeroPedido(rs.pedidoId);
  const html = `
    <p>Rollo <b>${esc(rs.rolloId)}</b>${ped ? `, pedido <b>${esc(ped)}</b>` : ''}. Reservaste <b>${m(rs.metros)}</b>.</p>
    ${campo({ id: 'real', etiqueta: 'Metros realmente utilizados', tipo: 'decimal', valor: String(rs.metros), req: true })}
    <p class="sub" id="real-calc" aria-live="polite"></p>
    ${areaTexto({ id: 'obs', etiqueta: 'Observaciones (opcional)', filas: 2 })}
    <p class="chico-txt">Esto descuenta del rollo solo los metros usados y libera el sobrante de la reserva. Solo se puede registrar una vez por reserva.</p>`;
  const datos = await dialogo({
    titulo: 'Registrar consumo real',
    html,
    aceptar: 'Registrar consumo',
    montar: (el) => {
      montarDictado(el);
      const inp = el.querySelector('#real');
      const calc = el.querySelector('#real-calc');
      const act = () => {
        const n = L.leerNumero(inp.value);
        if (Number.isNaN(n) || n < 0) { calc.textContent = ''; return; }
        const dif = L.redondear(rs.metros - n);
        calc.textContent = dif > 0 ? `Sobrante que se libera: ${m(dif)}` : dif < 0 ? `Se usaron ${m(-dif)} más de los reservados.` : 'Se usó exactamente lo reservado.';
      };
      inp.addEventListener('input', act); act();
    },
    leer: (el) => {
      const n = L.leerNumero(val(el, 'real'));
      if (Number.isNaN(n) || n < 0) return { ok: false, error: 'Escribe los metros usados con números, por ejemplo 18.90.' };
      return { ok: true, valor: { reales: n, observaciones: val(el, 'obs') } };
    },
  });
  if (!datos) return false;
  const r = await correr((confirmado) => D.registrarConsumo(rs.id, { ...datos, confirmado }), { exito: '' });
  if (!r.ok) return false;
  const sobrante = L.redondear(rs.metros - datos.reales);
  toast(sobrante > 0 ? `Consumo registrado: ${m(datos.reales)}. Se liberaron ${m(sobrante)}.` : `Consumo registrado: ${m(datos.reales)}.`);
  await refrescar();
  return true;
}

export async function entregarACorte(pedido, reservasActivas) {
  const total = reservasActivas.reduce((s, r) => s + L.aCm(r.metros), 0) / 100;
  const ok = await confirmar(
    'Entregar material a corte',
    [`Pedido ${pedido.numero}: se entregarán ${reservasActivas.length} reserva(s), ${m(total)} en total.`, 'Los metros siguen contando en el rollo hasta que registres el consumo real.'],
    { aceptar: 'Registrar entrega' },
  );
  if (!ok) return false;
  const r = await correr(() => D.entregarACorte(pedido.id), { exito: 'Entrega a corte registrada' });
  if (r.ok) await refrescar();
  return !!r.ok;
}
