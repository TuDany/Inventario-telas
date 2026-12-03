from playwright.sync_api import sync_playwright
URL='http://localhost:8765/'
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':412,'height':860}, device_scale_factor=1, is_mobile=True, has_touch=True, locale='es-MX', timezone_id='America/Mexico_City'); pg=ctx.new_page()
    pg.goto(URL+'#/config'); pg.wait_for_selector('#b-demo'); pg.click('#b-demo'); pg.wait_for_selector('.modal'); pg.click('.modal [data-x=aceptar]'); pg.wait_for_timeout(900)
    pg.evaluate("""async () => { const D = await import('./db.js'); const S = await import('./estado.js'); await S.recargar();
      const t = S.E.trazos.find(x => x.material === 'principal'); await D.reservarParaTrazo(t.id, [{codigo: 'DEMO-001', metros: 19.44}]); }""")
    def foto(ruta, nombre, full=True):
        pg.goto(URL+ruta); pg.wait_for_timeout(500); pg.screenshot(path=f'pruebas/capturas/{nombre}.png', full_page=full)
    foto('#/', 'r1_inicio'); foto('#/inventario', 'r2_inventario'); foto('#/rollo/DEMO-001', 'r3_ficha')
    pid = pg.evaluate("import('./estado.js').then(m => m.E.pedidos.find(p => p.numero === 'DEMO-P1').id)")
    foto(f'#/pedido/{pid}', 'r4_pedido')
    tid = pg.evaluate("import('./estado.js').then(m => m.E.trazos.find(t => t.material === 'forro').id)")
    foto(f'#/trazo/{tid}/reservar', 'r5_reservar'); foto('#/pedidos', 'r6_pedidos')
    foto('#/registrar', 'r7_registrar', full=False); foto('#/escanear', 'r8_escanear', full=False); foto('#/config', 'r9_config', full=False)
    b.close()
print('capturas listas')
