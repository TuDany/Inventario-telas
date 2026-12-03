import sys, re
from playwright.sync_api import sync_playwright
URL = 'http://localhost:8765/'
errores = []
def ok(c, msg):
    print(('  OK   ' if c else '  FALLA'), msg)
    if not c: errores.append(msg)
def espera_hash(pg, patron, t=8000):
    pg.wait_for_function("re => new RegExp(re).test(location.hash)", arg=patron, timeout=t); pg.wait_for_timeout(250)
def toca(pg, sel):
    pg.locator(sel).first.evaluate("e => e.scrollIntoView({block: 'center'})"); pg.locator(sel).first.click()
def acepta(pg):
    pg.click('.modal [data-x=aceptar]'); pg.wait_for_timeout(350)
def cifras(pg):
    t = pg.inner_text('.cifras').replace('\n', ' ')
    return {k: v for v, k in re.findall(r'(\d[\d.,]*)\s*(Disponible|Reservado|Físico)', t)}

with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(**p.devices['Pixel 7'], locale='es-MX'); pg = ctx.new_page(); log = []
    pg.on('console', lambda m: log.append(m.text) if m.type == 'error' else None); pg.on('pageerror', lambda e: log.append(str(e)))
    pg.goto(URL + '#/config'); pg.wait_for_selector('#b-demo'); toca(pg, '#b-demo'); pg.wait_for_selector('.modal'); acepta(pg); pg.wait_for_timeout(900)

    print('1) Editar un rollo sin movimientos: se pueden corregir los metros iniciales')
    pg.goto(URL + '#/rollo/DEMO-002/editar'); pg.wait_for_selector('#form-rollo')
    ok(not pg.locator('#metros').is_disabled(), 'el campo de metros iniciales está habilitado')
    pg.fill('#metros', '33'); pg.fill('#observaciones', 'Se midió de nuevo'); toca(pg, '#guardar'); espera_hash(pg, r'^#/rollo/DEMO-002$')
    pg.wait_for_selector('.cifras'); c = cifras(pg)
    ok(c.get('Físico') == '33.00' and c.get('Disponible') == '33.00', f'la ficha muestra 33.00 m (antes 32.50): {c}')
    ok('corregidos de 32.50 a 33.00' in pg.inner_text('.historial'), 'el historial deja constancia de la corrección')

    print('2) Con movimientos, los metros iniciales ya no se editan a mano')
    pg.goto(URL + '#/rollo/DEMO-001'); pg.wait_for_selector('#b-ajuste'); toca(pg, '#b-ajuste'); pg.wait_for_selector('#contado'); pg.fill('#contado', '49.5'); pg.fill('#motivo', 'Conteo'); acepta(pg); pg.wait_for_timeout(300)
    pg.goto(URL + '#/rollo/DEMO-001/editar'); pg.wait_for_selector('#form-rollo')
    ok(pg.locator('#metros').is_disabled(), 'el campo de metros iniciales queda bloqueado y remite a «Ajustar inventario»')
    pg.goto(URL + '#/rollo/DEMO-001'); pg.wait_for_selector('.cifras')
    ok(cifras(pg).get('Físico') == '49.50', 'el ajuste a 49.50 m quedó registrado')

    print('3) Combinar dos rollos de distinto tono: avisa y pide confirmar')
    pid = pg.evaluate("""async () => { const D = await import('./db.js'); const S = await import('./estado.js');
      const p = await D.guardarPedido({numero: 'T-1', modelo: 'Prueba mezcla', fechaEntrega: '2026-12-20', tallas: [{talla: 'M', piezas: 5}], telaPrincipal: {nombre: 'Crepé', color: 'Azul', tono: ''}, estado: 'listo_trazo'});
      const t = await D.guardarTrazo({pedidoId: p.id, material: 'principal', telaNombre: 'Crepé', color: 'Azul', tono: '', anchoM: 1.42, largoM: 12, tendidos: 5, tallas: [{talla: 'M', piezas: 5}]});
      await S.recargar(); return t.id; }""")
    pg.goto(URL + f'#/trazo/{pid}/reservar'); pg.wait_for_selector('.pasos')
    n = pg.locator('.sel-rollo').count(); ok(n == 2, f'hay 2 rollos compatibles (DEMO-001 y DEMO-002); el de 138 cm se descarta por ancho: {n}')
    ok('Ancho insuficiente' in pg.locator('details').last.text_content(), 'el rollo ancho 138 cm aparece como descartado por ancho insuficiente')
    ok(pg.locator('.sel-rollo.marcado').count() == 0, 'ningún rollo alcanza solo (60 m), así que no se propone ninguno')
    ok('Ningún rollo alcanza por sí solo' in pg.inner_text('#vista'), 'avisa que hay que combinar rollos')
    ok('tonos distintos' in pg.inner_text('#vista'), 'avisa que los tonos son distintos entre sí')
    ok(pg.locator('#b-reservar').is_disabled(), 'el botón Reservar está deshabilitado sin selección')
    for r in pg.locator('.sel-rollo input[type=checkbox]').all(): r.check()
    pg.wait_for_timeout(200)
    vals = [i.input_value() for i in pg.locator('.sel-rollo .asig input').all()]; print('     reparto sugerido:', vals)
    ok('Estás mezclando rollos' in pg.inner_text('#aviso-mezcla'), 'aparece la alerta de mezcla de color o tono')
    ok(not pg.locator('#b-reservar').is_disabled(), 'con 60 m asignados se habilita Reservar')
    toca(pg, '#b-reservar'); pg.wait_for_selector('.modal'); ok('distinto color o tono' in pg.inner_text('.modal'), 'el diálogo de confirmación repite la advertencia de mezcla'); acepta(pg); espera_hash(pg, r'^#/pedido/\d+$')
    pg.goto(URL + '#/rollo/DEMO-002'); pg.wait_for_selector('.cifras'); c2 = cifras(pg)
    pg.goto(URL + '#/rollo/DEMO-001'); pg.wait_for_selector('.cifras'); c1 = cifras(pg); print('     DEMO-001:', c1, '| DEMO-002:', c2)
    ok(c1['Reservado'] == '49.50' and c1['Disponible'] == '0.00', 'DEMO-001 queda con 49.50 m reservados y 0.00 disponibles')
    ok(c2['Reservado'] == '10.50' and c2['Disponible'] == '22.50', 'DEMO-002 queda con 10.50 m reservados y 22.50 disponibles (33.00 − 10.50)')
    ok(c1['Físico'] == '49.50' and c2['Físico'] == '33.00', 'reservar no tocó los metros físicos de ninguno de los dos')

    print('4) Dar de baja un rollo con reservas está bloqueado')
    toca(pg, '#b-baja'); pg.wait_for_selector('#motivo'); pg.fill('#motivo', 'Prueba'); acepta(pg); pg.wait_for_timeout(400)
    ok('reservados' in pg.inner_text('.modal'), 'la baja se rechaza explicando que hay metros reservados'); acepta(pg)

    print('5) Consumo real mayor que lo reservado: pide confirmación explícita')
    res = pg.evaluate("""async () => { const S = await import('./estado.js'); await S.recargar(); const r = S.E.reservas.find(x => x.rolloId === 'DEMO-002' && x.estado === 'activa'); return {id: r.id, m: r.metros}; }""")
    pg.goto(URL + '#/rollo/DEMO-002'); pg.wait_for_selector('[data-consumo]'); fis0 = cifras(pg)['Físico']
    toca(pg, '[data-consumo]'); pg.wait_for_selector('#real'); pg.fill('#real', str(res['m'] + 1)); acepta(pg); pg.wait_for_selector('.modal')
    ok('más de los reservados' in pg.inner_text('.modal') or 'más' in pg.inner_text('.modal'), 'aparece «¿Continuar de todos modos?» con el aviso de exceso')
    ok(cifras(pg).get('Físico') == fis0, 'mientras no confirmes, el físico no cambia')
    acepta(pg); pg.wait_for_timeout(500)
    esperado = f'{float(fis0) - res["m"] - 1:.2f}'
    ok(cifras(pg).get('Físico') == esperado, f'tras confirmar queda {esperado} m (era {fis0}, se usaron {res["m"] + 1:.2f})')
    pg.goto(URL + '#/reportes'); pg.wait_for_selector('.alerta'); ok('Todo coherente' in pg.inner_text('#vista'), 'integridad: Todo coherente tras todas estas operaciones')
    print('CONSOLA:', log or 'sin errores'); b.close()
print('\nRESULTADO:', 'TODO BIEN' if not errores else f'{len(errores)} FALLAS: {errores}'); sys.exit(1 if errores else 0)
