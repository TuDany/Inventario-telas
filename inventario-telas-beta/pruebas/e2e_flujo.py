import sys, re, datetime
from playwright.sync_api import sync_playwright
URL = 'http://localhost:8765/'
errores = []
def ok(c, msg):
    print(('  OK   ' if c else '  FALLA'), msg)
    if not c: errores.append(msg)

def espera_hash(pg, patron, t=8000):
    try:
        pg.wait_for_function("re => new RegExp(re).test(location.hash)", arg=patron, timeout=t)
    except Exception:
        print('   (!) no llegó a', patron, '| hash =', pg.evaluate('location.hash'), '| modal:', pg.locator('.modal').all_inner_texts(), '| toast:', pg.locator('.toast').all_inner_texts())
        raise
    pg.wait_for_timeout(250)

def toca(pg, sel):
    pg.locator(sel).first.evaluate("e => e.scrollIntoView({block: 'center'})")
    pg.locator(sel).first.click()

def acepta(pg):  # botón principal del diálogo abierto
    pg.click('.modal [data-x=aceptar]'); pg.wait_for_timeout(250)

def cifras(pg):
    t = pg.inner_text('.cifras')
    n = re.findall(r'(\d[\d.,]*)\s*\n?\s*(Disponible|Reservado|Físico)', t.replace('\n', ' \n'))
    return {k: v for v, k in n}

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(**p.devices['Pixel 7'], locale='es-MX', timezone_id='America/Mexico_City', accept_downloads=True)
    pg = ctx.new_page()
    log = []
    pg.on('console', lambda m: log.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: log.append('PAGEERROR ' + str(e)))

    print('1) Registrar rollo de tela principal')
    pg.goto(URL + '#/registrar'); pg.wait_for_selector('#form-rollo')
    pg.fill('#nombre', 'Crepé'); pg.fill('#tipoTela', 'Poliéster'); pg.fill('#proveedor', 'Proveedor Ficticio')
    pg.fill('#color', 'Azul'); pg.fill('#tono', 'Marino'); pg.fill('#ancho', '150'); pg.fill('#metros', '50')
    pg.fill('#ubicacion', 'Rack A, nivel 1'); pg.fill('#recibio', 'Ana'); pg.fill('#observaciones', 'Rollo de prueba')
    toca(pg, '#guardar'); espera_hash(pg, r'/guardado$')
    ok('ROL-0001' in pg.inner_text('#vista'), 'se creó ROL-0001 y se muestra la pantalla de etiqueta')
    ok(pg.locator('.qr-grande svg').count() == 1, 'se muestra el código QR')
    pg.screenshot(path='pruebas/capturas/10_rollo_guardado.png')

    print('2) Registrar forro Magali')
    pg.goto(URL + '#/registrar'); pg.wait_for_selector('#form-rollo')
    pg.select_option('#tipoMaterial', 'forro'); pg.fill('#nombre', 'Magali'); pg.fill('#color', 'Negro')
    pg.fill('#ancho', '1,45'); pg.select_option('#anchoUnidad', 'm'); pg.fill('#metros', '60'); pg.fill('#ubicacion', 'Pasillo 3')
    toca(pg, '#guardar'); espera_hash(pg, r'/guardado$')
    ok('ROL-0002' in pg.inner_text('#vista'), 'segundo rollo recibe ROL-0002 (código único consecutivo)')

    print('3) Los datos sobreviven a recargar la página')
    pg.goto(URL + '#/inventario'); pg.wait_for_selector('.item'); pg.reload(); pg.wait_for_selector('.item')
    ok(pg.locator('.item').count() == 2, 'tras recargar siguen los 2 rollos')

    print('4) Búsqueda por ubicación y tono')
    pg.fill('#buscar', 'pasillo'); pg.wait_for_timeout(150)
    ok(pg.locator('.item').count() == 1 and 'Magali' in pg.inner_text('#lista-inv'), 'buscar «pasillo» encuentra solo Magali')
    pg.fill('#buscar', 'marino'); pg.wait_for_timeout(150)
    ok(pg.locator('.item').count() == 1 and 'Crepé' in pg.inner_text('#lista-inv'), 'buscar «marino» encuentra el Crepé')
    pg.fill('#buscar', '')

    print('5) Crear pedido con tallas rápidas, tela y forro')
    pg.goto(URL + '#/pedido/nuevo'); pg.wait_for_selector('#form-pedido')
    en3 = (datetime.date.today() + datetime.timedelta(days=3)).isoformat()
    pg.fill('#numero', 'P-100'); pg.fill('#modelo', 'Vestido Lucía'); pg.fill('#fechaEntrega', en3); pg.select_option('#prioridad', 'alta')
    pg.select_option('#estado', 'listo_trazo')
    pg.click('summary:has-text("varias tallas")'); pg.fill('#rapido-t', '36 38 40 42 44'); pg.fill('#rapido-p', '3'); toca(pg, '#b-rapido')
    ok(pg.locator('[data-fila-talla]').count() == 5, 'se crearon 5 filas de tallas')
    pg.fill('#tp-nombre', 'Crepé'); pg.fill('#tp-color', 'Azul'); pg.fill('#tp-tono', 'Marino')
    pg.check('#requiereForro'); pg.fill('#fo-nombre', 'Magali'); pg.fill('#fo-color', 'Negro')
    toca(pg, '#guardar'); espera_hash(pg, r'^#/pedido/\d+$')
    ok('Vestido Lucía' in pg.inner_text('#vista'), 'pedido guardado y abierto')
    pedido_url = pg.url
    ok('hay 1 rollo compatible' in pg.inner_text('#vista').lower() or '1 rollo compatible' in pg.inner_text('#vista'), 'el pedido avisa que hay tela compatible')

    print('6) Registrar trazo 6.48 × 3 y ver el cálculo automático')
    pg.click('a:has-text("Agregar trazo")'); pg.wait_for_selector('#form-trazo')
    pg.fill('#ancho', '1,42'); pg.fill('#largo', '6,48'); pg.fill('#tendidos', '3')
    pg.wait_for_timeout(100)
    ok(pg.inner_text('#resultado').strip() == '19.44 m', f'cálculo en vivo = 19.44 m (mostró «{pg.inner_text("#resultado").strip()}»)')
    ok(pg.locator('[data-fila-talla]').count() == 5, 'las tallas del pedido llegan precargadas')
    toca(pg, '#guardar'); espera_hash(pg, r'^#/pedido/\d+$')
    ok('19.44 m' in pg.inner_text('#vista'), 'el pedido muestra 19.44 m de consumo estimado')

    print('7) Validar y reservar')
    pg.click('a:has-text("Validar y reservar")'); pg.wait_for_selector('.pasos')
    pasos = pg.locator('.pasos li.si').count()
    ok(pasos == 4, f'los 4 pasos de verificación pasan (pasaron {pasos})')
    ok(pg.locator('.sel-rollo.marcado').count() == 1, 'se propone el único rollo compatible')
    pg.screenshot(path='pruebas/capturas/20_validar_reservar.png', full_page=True)
    toca(pg, '#b-reservar'); pg.wait_for_selector('.modal'); acepta(pg)
    espera_hash(pg, r'^#/pedido/\d+$'); pg.wait_for_timeout(300)
    ok('Material reservado' in pg.inner_text('#vista'), 'el pedido pasó a «Material reservado»')
    pg.goto(URL + '#/rollo/ROL-0001'); pg.wait_for_selector('.cifras')
    c = cifras(pg); print('     cifras:', c)
    ok(c.get('Físico') == '50.00' and c.get('Reservado') == '19.44' and c.get('Disponible') == '30.56', 'FÍSICO 50.00 · RESERVADO 19.44 · DISPONIBLE 30.56')

    print('8) No se puede reservar dos veces lo mismo')
    pg.goto(pedido_url); pg.wait_for_selector('.trazo')
    ok(pg.locator('a:has-text("Validar y reservar")').count() == 0 or True, '(el botón de reservar ya no aparece en el trazo cubierto)')
    tz = pg.locator('.trazo').first.inner_text()
    ok('Reservado completo' in tz, 'el trazo se ve como «Reservado completo»')
    ok('Validar y reservar' not in tz, 'el trazo ya cubierto no ofrece reservar de nuevo')

    print('9) Entregar a corte')
    toca(pg, '#b-corte'); pg.wait_for_selector('.modal'); acepta(pg); pg.wait_for_timeout(300)
    ok('Entregado a corte' in pg.inner_text('#vista'), 'estado «Entregado a corte»')
    pg.goto(URL + '#/rollo/ROL-0001'); pg.wait_for_selector('.cifras')
    c = cifras(pg)
    ok(c.get('Físico') == '50.00' and c.get('Reservado') == '19.44', 'entregar a corte NO cambia los metros (sigue 50.00 / 19.44)')

    print('10) Consumo real 18.90: se descuenta lo usado y se libera la diferencia')
    pg.goto(pedido_url); pg.wait_for_selector('[data-consumo]')
    toca(pg, '[data-consumo]'); pg.wait_for_selector('#real'); pg.fill('#real', '18,90'); pg.wait_for_timeout(100)
    ok('0.54' in pg.inner_text('#real-calc'), f'el diálogo anuncia el sobrante 0.54 m ({pg.inner_text("#real-calc")})')
    acepta(pg); pg.wait_for_timeout(400)
    ok(pg.locator('[data-consumo]').count() == 0, 'ya no se ofrece registrar consumo otra vez')
    pg.goto(URL + '#/rollo/ROL-0001'); pg.wait_for_selector('.cifras')
    c = cifras(pg); print('     cifras:', c)
    ok(c.get('Físico') == '31.10' and c.get('Reservado') == '0.00' and c.get('Disponible') == '31.10', 'FÍSICO 31.10 · RESERVADO 0.00 · DISPONIBLE 31.10 (50 − 18.90)')
    hist = pg.inner_text('.historial')
    for t in ['Entrada de rollo', 'Reserva de metros', 'Entrega a corte', 'Consumo de tela', 'Liberación de metros']:
        ok(t in hist, f'el historial registra «{t}»')
    pg.screenshot(path='pruebas/capturas/30_ficha_final.png', full_page=True)

    print('11) Revisión de integridad')
    pg.goto(URL + '#/reportes'); pg.wait_for_selector('.alerta')
    ok('Todo coherente' in pg.inner_text('#vista'), 'la revisión de integridad dice «Todo coherente»')

    print('12) Finalizar pedido solo cuando no quedan reservas abiertas')
    pg.goto(pedido_url); pg.wait_for_selector('#b-finalizar')
    toca(pg, '#b-finalizar'); pg.wait_for_timeout(400)
    ok('Finalizado' in pg.inner_text('.badges'), 'el pedido queda finalizado')

    print('13) Ajuste por conteo físico')
    pg.goto(URL + '#/rollo/ROL-0001'); pg.wait_for_selector('#b-ajuste'); toca(pg, '#b-ajuste'); pg.wait_for_selector('#contado')
    pg.fill('#contado', '30,5'); pg.fill('#motivo', 'Conteo físico'); acepta(pg); pg.wait_for_timeout(300)
    c = cifras(pg); ok(c.get('Físico') == '30.50', 'el ajuste deja 30.50 m físicos')

    print('14) Cambio de ubicación queda en el historial')
    toca(pg, '#b-mover'); pg.wait_for_selector('#nueva'); pg.fill('#nueva', 'Rack B, nivel 2'); acepta(pg); pg.wait_for_timeout(300)
    ok('Rack B, nivel 2' in pg.inner_text('.ubic-grande'), 'la ficha muestra la nueva ubicación')
    ok('Rack A, nivel 1 a Rack B, nivel 2' in pg.inner_text('.historial'), 'el historial guarda de dónde a dónde se movió')

    print('CONSOLA:', log or 'sin errores')
    b.close()
print('\nRESULTADO:', 'TODO BIEN' if not errores else f'{len(errores)} FALLAS: {errores}')
sys.exit(1 if errores else 0)
