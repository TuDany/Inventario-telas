# Regresión: abrir una pantalla varias veces no debe acumular oyentes de clic (un toque = una acción).
import sys
from playwright.sync_api import sync_playwright
URL='http://localhost:8765/'
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(**p.devices['Pixel 7'], locale='es-MX', accept_downloads=True); pg=ctx.new_page()
    pg.goto(URL+'#/config'); pg.wait_for_selector('#b-demo'); pg.click('#b-demo'); pg.wait_for_selector('.modal'); pg.click('.modal [data-x=aceptar]'); pg.wait_for_timeout(900)
    for _ in range(3):
        for r in ['#/inventario', '#/mas', '#/pedidos', '#/reportes']:
            pg.goto(URL+r); pg.wait_for_timeout(120)
    pg.goto(URL+'#/inventario'); pg.wait_for_selector('[data-bajas]'); pg.locator('[data-bajas]').evaluate('e => e.click()'); pg.wait_for_timeout(150)
    activo = pg.locator('[data-bajas].activo').count() == 1
    print('un toque en «Incluir bajas» lo deja activo (se alterna UNA vez):', 'OK' if activo else 'FALLA')
    pg.goto(URL+'#/reportes'); pg.wait_for_selector('[data-csv]')
    n = []
    pg.on('download', lambda d: n.append(d))
    pg.locator('[data-csv=rollos]').evaluate('e => e.click()'); pg.wait_for_timeout(800)
    print('un toque en «CSV de rollos» descarga', len(n), 'archivo(s):', 'OK' if len(n) == 1 else 'FALLA')
    b.close()
sys.exit(0 if (activo and len(n) == 1) else 1)
