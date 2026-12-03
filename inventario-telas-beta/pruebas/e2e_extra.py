import sys, re, json, os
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
    pg.click('.modal [data-x=aceptar]'); pg.wait_for_timeout(300)
def cifras(pg):
    t = pg.inner_text('.cifras').replace('\n', ' ')
    return {k: v for v, k in re.findall(r'(\d[\d.,]*)\s*(Disponible|Reservado|Físico)', t)}

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(**p.devices['Pixel 7'], locale='es-MX', timezone_id='America/Mexico_City', accept_downloads=True)
    pg = ctx.new_page(); log = []
    pg.on('console', lambda m: log.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: log.append('PAGEERROR ' + str(e)))

    print('A) Datos de prueba ficticios')
    pg.goto(URL + '#/config'); pg.wait_for_selector('#b-demo'); toca(pg, '#b-demo'); pg.wait_for_selector('.modal'); acepta(pg); pg.wait_for_timeout(800)
    pg.goto(URL + '#/inventario'); pg.wait_for_selector('.item')
    ok(pg.locator('.item').count() == 5, 'se cargaron 5 rollos DEMO')
    ok(pg.locator('.item .badge:has-text("Prueba")').count() == 5, 'los 5 están marcados como «Prueba»')
    pg.goto(URL + '#/'); pg.wait_for_selector('.gran-cifra')
    print('     inicio:', pg.inner_text('.gran-cifra').replace('\n', ' '))
    ok('Poca tela' in pg.inner_text('#vista'), 'el inicio avisa de poca tela (DEMO-005 tiene 4.20 m)')
    ok('detenido por falta de material' in pg.inner_text('#vista'), 'el inicio avisa de un pedido detenido por falta de material')
    ok('vencido' in pg.inner_text('#vista').lower(), 'el inicio avisa de un pedido vencido')
    pg.screenshot(path='pruebas/capturas/40_inicio_con_datos.png', full_page=True)

    print('B) Fotos: etiqueta y tela se guardan y se ven')
    pg.goto(URL + '#/registrar'); pg.wait_for_selector('#form-rollo')
    pg.set_input_files('[data-foto-campo=fotoTela] [data-foto-in=galeria]', '/tmp/foto_prueba.jpg')
    pg.set_input_files('[data-foto-campo=fotoEtiqueta] [data-foto-in=camara]', '/tmp/foto_prueba.jpg')
    pg.wait_for_selector('[data-foto-campo=fotoTela] .foto-prev img'); pg.wait_for_selector('[data-foto-campo=fotoEtiqueta] .foto-prev img')
    pg.fill('#nombre', 'Gabardina'); pg.fill('#color', 'Beige'); pg.fill('#ancho', '148'); pg.fill('#metros', '35.5'); pg.fill('#ubicacion', 'Almacén temporal')
    pg.click('#guardar'); espera_hash(pg, r'/guardado$')
    cod_foto = re.search(r'rollo/([^/]+)/guardado', pg.evaluate('location.hash')).group(1); print('     rollo con fotos:', cod_foto)
    pg.goto(URL + f'#/rollo/{cod_foto}'); pg.wait_for_selector('.ficha-portada')
    pg.wait_for_selector('.ficha-portada .foto-prev img'); ok(True, 'la foto de la tela aparece en la ficha')
    ok(pg.locator('[data-ver] img').count() >= 2, 'también la foto de la etiqueta del proveedor')
    tam = pg.evaluate("() => document.querySelector('.ficha-portada img').naturalWidth")
    ok(tam <= 1280, f'la foto se reduce para no llenar la memoria (ancho guardado: {tam}px)')

    print('C) Operaciones simultáneas no pueden descontar dos veces')
    r = pg.evaluate("""async () => {
      const D = await import('./db.js');
      const a = await Promise.all([D.consumoDirecto('DEMO-005', {metros: 3, motivo: 'prueba'}), D.consumoDirecto('DEMO-005', {metros: 3, motivo: 'prueba'})]);
      return a.map(x => x.ok);
    }""")
    ok(sorted(r) == [False, True], f'dos consumos simultáneos de 3 m sobre un rollo de 4.20 m: solo uno pasa {r}')
    pg.goto(URL + '#/rollo/DEMO-005'); pg.wait_for_selector('.cifras'); c = cifras(pg)
    ok(c.get('Físico') == '1.20', f'quedan 1.20 m (4.20 − 3.00), mostró {c.get("Físico")}')
    r = pg.evaluate("""async () => {
      const D = await import('./db.js'); const E = (await import('./estado.js')); await E.recargar();
      const t = E.E.trazos.find(x => x.material === 'principal' && x.esDemo);
      const a = await Promise.all([D.reservarParaTrazo(t.id, [{codigo: 'DEMO-001', metros: 19.44}]), D.reservarParaTrazo(t.id, [{codigo: 'DEMO-001', metros: 19.44}])]);
      return a.map(x => x.ok);
    }""")
    ok(sorted(r) == [False, True], f'dos reservas simultáneas del mismo trazo: solo una pasa {r}')
    pg.goto(URL + '#/rollo/DEMO-001'); pg.wait_for_selector('.cifras'); c = cifras(pg)
    ok(c.get('Reservado') == '19.44', f'reservado exacto 19.44 (no 38.88), mostró {c.get("Reservado")}')

    print('D) Respaldo, borrado total y restauración')
    pg.goto(URL + '#/config'); pg.wait_for_selector('#b-resp')
    with pg.expect_download() as dl: toca(pg, '#b-resp')
    ruta_resp = '/tmp/respaldo_prueba.json'; dl.value.save_as(ruta_resp)
    resp = json.load(open(ruta_resp, encoding='utf-8'))
    ok(resp['app'] == 'inventario-textil' and resp['formato'] == 1, 'el archivo de respaldo se identifica como de esta app (formato 1)')
    ok(len(resp['datos']['rollos']) == 6 and len(resp['fotos']) == 2, f'contiene 6 rollos y 2 fotos ({len(resp["datos"]["rollos"])} / {len(resp["fotos"])})')
    print('     tamaño del respaldo:', round(os.path.getsize(ruta_resp) / 1024), 'KB')
    pg.wait_for_timeout(500)
    ok('hace' in pg.inner_text('#vista') or 'hoy' in pg.inner_text('#vista'), 'la app anota la fecha del último respaldo')
    antes = pg.evaluate("""async () => { const E = await import('./estado.js'); await E.recargar(); const t = Object.fromEntries([...E.E.mapaTot].map(([k, v]) => [k, [v.fCm, v.rCm]])); return t; }""")
    toca(pg, '#b-todo'); pg.wait_for_selector('#conf'); pg.fill('#conf', 'BORRAR'); acepta(pg); pg.wait_for_timeout(600)
    pg.goto(URL + '#/inventario'); pg.wait_for_timeout(300)
    ok('Todavía no hay rollos' in pg.inner_text('#vista'), 'tras «Borrar todo» el inventario queda vacío')
    pg.goto(URL + '#/config'); pg.wait_for_selector('#arch-resp', state='attached')
    pg.set_input_files('#arch-resp', ruta_resp); pg.wait_for_selector('.modal'); print('     diálogo:', pg.inner_text('.modal-cuerpo').replace('\n', ' ')[:150])
    acepta(pg); pg.wait_for_timeout(1200)
    despues = pg.evaluate("""async () => { const E = await import('./estado.js'); await E.recargar(); const t = Object.fromEntries([...E.E.mapaTot].map(([k, v]) => [k, [v.fCm, v.rCm]])); return t; }""")
    ok(antes == despues and len(despues) == 6, 'tras restaurar, los metros físicos y reservados de los 6 rollos son idénticos a los de antes')
    pg.goto(URL + f'#/rollo/{cod_foto}'); pg.wait_for_selector('.ficha-portada .foto-prev img'); ok(True, 'las fotos también regresaron')
    pg.goto(URL + '#/reportes'); pg.wait_for_selector('.alerta'); ok('Todo coherente' in pg.inner_text('#vista'), 'la revisión de integridad sigue en «Todo coherente»')

    print('E) Archivos inválidos no dañan nada')
    open('/tmp/malo.json', 'w').write('esto no es json {')
    open('/tmp/otro.json', 'w').write(json.dumps({'app': 'otra-cosa', 'datos': {}}))
    pg.goto(URL + '#/config'); pg.wait_for_selector('#arch-resp', state='attached')
    for f in ['/tmp/malo.json', '/tmp/otro.json']:
        pg.set_input_files('#arch-resp', f); pg.wait_for_selector('.modal'); t = pg.inner_text('.modal')[:90].replace('\n', ' ')
        acepta(pg); ok(True, f'{os.path.basename(f)} rechazado: «{t}»')
    pg.goto(URL + '#/inventario'); pg.wait_for_selector('.item'); ok(pg.locator('.item').count() == 6, 'los 6 rollos siguen intactos')

    print('F) Excel y CSV')
    pg.goto(URL + '#/config'); pg.wait_for_selector('#b-xlsx')
    with pg.expect_download() as dl: toca(pg, '#b-xlsx')
    dl.value.save_as('/tmp/app.xlsx')
    with pg.expect_download() as dl: toca(pg, '[data-csv=rollos]')
    dl.value.save_as('/tmp/app_rollos.csv')

    print('G) Etiqueta: PNG descargable y hoja de impresión')
    pg.goto(URL + '#/rollo/DEMO-001'); pg.wait_for_selector('#b-etq'); toca(pg, '#b-etq'); pg.wait_for_selector('#b-png')
    with pg.expect_download() as dl: pg.click('#b-png')
    dl.value.save_as('/tmp/etiqueta.png')
    pg.evaluate("window.print = () => {}")
    acepta(pg); pg.wait_for_timeout(500)
    ok(pg.evaluate("document.body.classList.contains('imprimiendo') && document.querySelectorAll('#zona-impresion .etq').length === 1"), 'al imprimir se prepara 1 etiqueta en la zona de impresión')
    pg.emulate_media(media='print'); pg.pdf(path='/tmp/etiqueta.pdf', prefer_css_page_size=True, print_background=True); pg.emulate_media(media='screen')

    print('H) Sin conexión')
    pg.goto(URL + '#/'); pg.wait_for_selector('#barra h1')
    pg.evaluate("navigator.serviceWorker.ready.then(() => 1)"); pg.reload(); pg.wait_for_selector('#barra h1'); pg.wait_for_timeout(500)
    ok(pg.evaluate("!!navigator.serviceWorker.controller"), 'el service worker controla la página')
    ctx.set_offline(True)
    pg.goto(URL + '#/rollo/DEMO-001'); pg.reload(); pg.wait_for_selector('.cifras', timeout=8000)
    ok('DEMO-001' in pg.inner_text('#barra h1'), 'SIN INTERNET: la ficha abre desde un enlace/QR y muestra los datos')
    pg.goto(URL + '#/registrar'); pg.wait_for_selector('#form-rollo')
    pg.fill('#nombre', 'Prueba offline'); pg.fill('#ancho', '140'); pg.fill('#metros', '10'); pg.fill('#ubicacion', 'Rack Z'); pg.click('#guardar'); espera_hash(pg, r'/guardado$')
    ok(True, 'SIN INTERNET: se puede registrar un rollo nuevo')
    ctx.set_offline(False)

    print('I) Enlace directo de un QR en un teléfono sin datos')
    ctx2 = b.new_context(**p.devices['Pixel 7'], locale='es-MX'); pg2 = ctx2.new_page()
    pg2.goto(URL + '#/rollo/ROL-0099'); pg2.wait_for_selector('#vista .panel')
    ok('No encontré el rollo ROL-0099' in pg2.inner_text('#vista'), 'un QR de un rollo que no está en este teléfono explica qué pasó')

    print('CONSOLA:', log or 'sin errores')
    b.close()
print('\nRESULTADO:', 'TODO BIEN' if not errores else f'{len(errores)} FALLAS: {errores}')
sys.exit(1 if errores else 0)
