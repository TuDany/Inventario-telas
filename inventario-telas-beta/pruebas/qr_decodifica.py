"""Decodifica con OpenCV los QR generados por qr.js y compara con el texto original."""
import json, sys
import numpy as np
import cv2

ruta = sys.argv[1] if len(sys.argv) > 1 else '/tmp/qr_casos.json'
casos = json.load(open(ruta, encoding='utf-8'))
det = cv2.QRCodeDetector()
bien = mal = omitidos = 0
fallos = []
for c in casos:
    if 'error' in c:
        omitidos += 1
        continue
    n = c['size']
    m = np.array([[int(ch) for ch in fila] for fila in c['filas']], dtype=np.uint8)

    def render(escala, margen=4):
        img = np.full(((n + 2 * margen) * escala,) * 2, 255, dtype=np.uint8)
        for y in range(n):
            for x in range(n):
                if m[y, x]:
                    img[(y + margen) * escala:(y + margen + 1) * escala, (x + margen) * escala:(x + margen + 1) * escala] = 0
        return img

    # El detector de OpenCV es caprichoso con algunas escalas; basta con que lo lea alguno de estos intentos.
    texto = ''
    for escala in (6, 8, 10, 5):
        texto, _, _ = det.detectAndDecode(render(escala))
        if texto == c['texto']:
            break
    if texto != c['texto'] and hasattr(cv2, 'QRCodeDetectorAruco'):
        texto, _, _ = cv2.QRCodeDetectorAruco().detectAndDecode(render(8))
    if texto == c['texto']:
        bien += 1
    else:
        mal += 1
        fallos.append((c['nivel'], c['version'], len(c['texto'].encode()), c['texto'][:30], texto[:30]))
print(f'decodificados bien: {bien}  mal: {mal}  fuera de capacidad (esperado): {omitidos}')
for f in fallos[:15]:
    print('FALLO', f)
sys.exit(1 if mal else 0)
