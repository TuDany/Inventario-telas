// operaciones.js — Acciones sobre compromisos de tela que se usan desde varias pantallas.
// Toda la matemática vive en logica.js y todo el guardado en db.js; aquí solo se pregunta y se avisa.

import * as L from './logica.js';
import * as D from './db.js';
import { dialogo, confirmar, correr, m, val, toast, esc, campo, areaTexto, montarDictado } from './ui.js';
import { refrescar } from './nucleo.js';
import { numeroPedido } from './estado.js';

export async function liberarReserva(rs) {
  const ped = numeroPedido(rs.pedidoId);
  const ok = await confirmar(
    'Liberar metros',
    [`${m(rs.metros)} del rollo ${rs.rolloId}${ped ? ` (${ped})` : ''} vuelven a estar disponibles.`, 'Los metros físicos no cambian.'],
    { aceptar: 'Liberar' },
  );
  if (!ok) return false;
  const r = await correr(() => D.liberarReserva(rs.id, 'Liberado manualmente'), { exito: `${m(rs.metros)} liberados` });
  if (r.ok) await refrescar();
  return !!r.ok;
}

export async function registrarConsumoReal(rs) {
  const ped = numeroPedido(rs.pedidoId);
  const html = `
    <p>Rollo <b>${esc(rs.rolloId)}</b>${ped ? ` · <b>${esc(ped)}</b>` : ''}<br>Comprometidos: <b>${m(rs.metros)}</b></p>
    ${campo({ id: 'real', etiqueta: 'Metros que realmente se usaron', tipo: 'decimal', valor: String(rs.metros), req: true })}
    <p class="sub" id="real-calc" aria-live="polite"></p>
    ${areaTexto({ id: 'obs', etiqueta: 'Notas (opcional)', filas: 2 })}
    <p class="chico-txt">Confirma solo con el dato real. Se registra una sola vez.</p>`;
  const datos = await dialogo({
    titulo: 'Consumo real',
    html,
    aceptar: 'Confirmar consumo',
    montar: (el) => {
      montarDictado(el);
      const inp = el.querySelector('#real');
      const calc = el.querySelector('#real-calc');
      const act = () => {
        const n = L.leerNumero(inp.value);
        if (Number.isNaN(n) || n < 0) { calc.textContent = ''; return; }
        const dif = L.redondear(rs.metros - n);
        calc.textContent = dif > 0 ? `Se liberan ${m(dif)}.` : dif < 0 ? `${m(-dif)} más de lo comprometido: se anota como ajuste.` : 'Exactamente lo comprometido.';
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
  toast(sobrante > 0 ? `Consumo: ${m(datos.reales)}. Liberados ${m(sobrante)}.` : `Consumo: ${m(datos.reales)}.`);
  await refrescar();
  return true;
}
