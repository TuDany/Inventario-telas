import sys, json
from playwright.sync_api import sync_playwright
URL = 'http://localhost:8765/'
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(**p.devices['Pixel 7'], locale='es-MX', timezone_id='America/Mexico_City')
    pg = ctx.new_page()
    errores = []
    pg.on('console', lambda m: errores.append(('console', m.text)) if m.type in ('error',) else None)
    pg.on('pageerror', lambda e: errores.append(('pageerror', str(e))))
    pg.on('requestfailed', lambda r: errores.append(('requestfailed', r.url)))
    pg.goto(URL); pg.wait_for_selector('#barra h1', timeout=8000)
    print('titulo:', pg.inner_text('#barra h1'))
    for ruta in ['#/inventario', '#/pedidos', '#/mas', '#/config', '#/reportes', '#/movimientos', '#/trazos', '#/acerca', '#/etiquetas', '#/registrar', '#/pedido/nuevo', '#/escanear']:
        pg.goto(URL + ruta); pg.wait_for_selector('#barra h1'); pg.wait_for_timeout(150)
        print(f'{ruta:18s}', pg.inner_text('#barra h1'))
    pg.goto(URL); pg.wait_for_timeout(300)
    pg.screenshot(path='pruebas/capturas/00_inicio_vacio.png')
    print('ERRORES:', errores or 'ninguno')
    b.close()
