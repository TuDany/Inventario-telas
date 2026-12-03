# Inventario de telas: versión beta 0.1

Aplicación web progresiva (PWA) para controlar rollos de tela, pedidos y trazos desde un teléfono Android.
Gratuita, sin cuentas, sin servidores y sin claves de pago. Todo el código está en la carpeta `sitio/`.

---

## 1. Cómo se construyó (arquitectura)

La opción más sencilla y duradera para una sola usuaria:

| Pieza | Elección | Por qué |
|---|---|---|
| Tipo de app | PWA de archivos estáticos (HTML, CSS y JavaScript puro) | Se abre en Chrome y se instala en la pantalla de inicio. No hay nada que compilar ni instalar. |
| Datos | IndexedDB del navegador | Es la base de datos que trae Chrome. Guarda datos y fotos, y sobrevive a cerrar la app o recargar. |
| Sin conexión | Service worker | Guarda los archivos de la app en el teléfono. Los datos no pasan por él. |
| QR | Generador propio (`qr.js`) | Sin librerías externas. Se comprobó que 99 códigos de prueba se leen con un decodificador independiente. |
| Cámara | `BarcodeDetector` de Chrome y `<input capture>` | Escanear QR y tomar fotos sin librerías. |
| Excel | Archivo `.xlsx` armado por la propia app | Se abre en Excel y LibreOffice. También hay CSV. |

**Regla que protege los metros.** Los metros de un rollo **nunca se guardan como un número editable**. Se calculan sumando el historial de movimientos:

- físico = suma de los cambios de físico
- reservado = suma de los cambios de reservado
- disponible = físico − reservado

Cada operación agrega movimientos nuevos; ninguno se edita ni se borra. Por eso un descuento no puede aplicarse dos veces. Además, cada operación ocurre dentro de una transacción que vuelve a leer el estado antes de escribir, y la pantalla Reportes incluye una **revisión de integridad** que comprueba que historial y reservas cuenten la misma historia.

---

## 2. Cómo ponerla en tu celular Android

**Importante:** la app **no se puede abrir tocando el archivo `index.html`**. La cámara, el modo sin conexión y la instalación solo funcionan cuando la app está publicada en una dirección `https://`. Publicarla es gratis y se hace una sola vez.

### Opción recomendada: GitHub Pages (gratis, desde el celular)

1. En Chrome del celular entra a **github.com** y crea una cuenta gratuita.
2. Descomprime `inventario-telas-beta.zip` con la app **Archivos de Google** (toca el zip y elige *Extraer*).
3. En GitHub crea un repositorio nuevo: botón **+** → *New repository*. Nombre: `inventario-telas`. Déjalo **Public** y créalo.
4. Toca **uploading an existing file**, elige **todos los archivos de la carpeta `sitio`** (son 23, todos en el mismo nivel, sin subcarpetas) y toca *Commit changes*.
5. Entra a **Settings → Pages**. En *Source* elige *Deploy from a branch*, rama `main`, carpeta `/ (root)`, y guarda. Si Chrome muestra la versión reducida de GitHub, usa el menú ⋮ → *Sitio para computadora*.
6. En uno o dos minutos tu app estará en `https://TU-USUARIO.github.io/inventario-telas/`.

Que el repositorio sea público significa que cualquiera podría ver **el código** de la app. **Tus datos no se suben nunca**: viven solo en tu teléfono. Las cuentas gratuitas de GitHub suelen requerir repositorio público para Pages; verifícalo al configurarlo.

Alternativas gratuitas con el mismo resultado: Cloudflare Pages y Netlify. Los pasos exactos no los probé.

### Instalarla como app

1. Abre tu dirección en **Chrome**.
2. Toca ⋮ → **Instalar aplicación** (o *Agregar a la pantalla de inicio*). También hay un botón en *Más → Configuración*.
3. Abre el ícono nuevo: funciona como una app, sin barra de direcciones.

Al instalarla, Chrome suele proteger mejor los datos contra borrado automático.

---

## 3. Dónde se guardan tus datos

- En **IndexedDB de Chrome, en este teléfono**, ligada a la dirección de la app. No se envían a ningún servidor.
- Las fotos se guardan reducidas (máximo 1280 px) dentro de la misma base.
- Cerrar la app, apagar el teléfono o recargar la página **no borra nada**.
- **Chrome sí puede borrar los datos** si limpias «datos de sitios», desinstalas Chrome, o el teléfono se queda sin espacio. Por eso los respaldos son obligatorios.
- Los datos pertenecen a **una dirección concreta**. Si algún día cambias la app a otra dirección, empezará vacía: haz un respaldo en la anterior y restáuralo en la nueva.
- Actualizar la app **no toca los datos**: el modo sin conexión solo guarda los archivos de la aplicación.

---

## 4. Respaldos

**Crear un respaldo:** *Más → Configuración y respaldos →* **Crear respaldo completo**. Se descarga un archivo `respaldo-telas_AAAA-MM-DD_HHMM.json` con todo, fotos incluidas.

**Sácalo del teléfono.** Usa el botón **Enviar respaldo a Drive, WhatsApp o correo** (aparece si tu teléfono lo permite) o súbelo a Google Drive. Si solo queda en el teléfono, un fallo del teléfono lo pierde junto con la app.

**Restaurar:** *Configuración →* **Elegir archivo de respaldo**. La app muestra qué contiene, valida que sea de esta aplicación y que sus cuentas cuadren, y **ofrece guardar antes los datos actuales**. Si el archivo no sirve, no cambia nada.

**Excel y CSV** sirven para consultar e imprimir. Para recuperar datos usa siempre el `.json`.

La pantalla de Inicio te recuerda hacer un respaldo si nunca lo has hecho o pasaron 7 días.

**Antes de registrar todo tu inventario**, haz esta comprobación: crea un respaldo, borra todo (*Zona de peligro*), restaura el archivo y confirma que los rollos y los metros siguen igual.

---

## 5. Primera prueba con cinco rollos reales

1. *Más → Configuración →* **Cargar datos de prueba** si quieres explorar primero. Verás rollos `DEMO-001…005` marcados «Prueba». Bórralos con **Borrar los datos de prueba** antes de empezar en serio.
2. **Registra tus 5 rollos** (Inicio → Registrar rollo): foto de la etiqueta, datos, metros, ubicación. Imprime o descarga la etiqueta de cada uno.
3. **Comprueba el ejemplo de tu enunciado.** Un rollo de 50 m, un pedido con un trazo de 6.48 m × 3 tendidos:
   - el trazo muestra **19.44 m**;
   - tras *Validar y reservar* el rollo muestra **Físico 50.00, Reservado 19.44, Disponible 30.56**;
   - tras *Entregar material a corte* esas cifras **no cambian**;
   - al registrar consumo real **18.90**, quedan **Físico 31.10, Reservado 0.00, Disponible 31.10**.
4. Escanea la etiqueta con la cámara del celular: debe abrirse la ficha del rollo. También funciona *Escanear* dentro de la app.
5. Haz un respaldo y restáuralo (sección 4).

---

## 6. Etiquetas QR

- El QR contiene solo un enlace con el **código del rollo** (por ejemplo `https://…/#/rollo/ROL-0001`), no sus datos.
- Tamaños: 50×30 mm (recomendado), 60×40, 40×40 y hoja A4 con varias.
- **Imprimir** abre el diálogo de impresión de Android. Con una impresora de etiquetas Bluetooth, usa **Descargar imagen (PNG)** y envíala desde la app de la impresora. No hay conexión directa con impresoras de etiquetas.
- Si cambias la app de dirección, las etiquetas ya impresas apuntan a la dirección vieja. El **escáner de dentro de la app sigue funcionando**, porque solo lee el código del rollo.

---

## 7. Actualizar la app

1. Sube a GitHub los archivos nuevos, reemplazando los anteriores.
2. En `sw.js` cambia `VERSION` por un texto nuevo (por ejemplo `telas-beta-2`); si no, los teléfonos conservarán la versión vieja.
3. Al abrir la app aparece el aviso **Actualizar**. Los datos no se tocan.

---

## 8. Estado de la versión beta

### Terminado y probado en un navegador (Chromium móvil)

- Rollos individuales con código único, fotos, QR y todos los datos pedidos; edición; baja
- Físico, reservado y disponible derivados del historial; ajustes, devoluciones y consumo sin pedido
- Ubicaciones editables con historial; búsqueda por nombre, color, tono, proveedor, código y ubicación; vistas por tela y por lugar
- Pedidos con los 9 estados, prioridad y aprobaciones; orden por fecha de entrega o prioridad
- Trazos con cálculo automático (largo × tendidos), varios por pedido y calculadora rápida
- Validación de tela, color, tono, ancho y metros; selección de uno o varios rollos; aviso al mezclar tonos
- Reservas, entrega a corte y consumo real con liberación del sobrante, sin descuentos dobles
- Panel de inicio con alertas, respaldo y restauración (.json con fotos), Excel y CSV, datos de prueba marcados como ficticios
- Funciona sin internet una vez abierta; se instala como app

### Pendiente (no está en la app)

- **Lectura de etiquetas y órdenes con IA.** No se incluyó. Alternativa gratuita para la siguiente etapa: OCR de código abierto que corre en el teléfono (Tesseract.js); su precisión con etiquetas de proveedor habría que medirla. Las opciones de IA en la nube con plan gratuito tienen límites que cambian; verifícalos al decidir. En cualquier caso, la IA solo propondría los datos y tú los confirmarías.
- **Varios usuarios e inicio de sesión.**
- **Sincronización en la nube.** Hoy los datos viven en un teléfono y se mueven con respaldos. Una sincronización gratuita (por ejemplo un servicio con plan gratuito limitado) sería opcional y se puede diseñar después.
- **Respaldo automático programado.** Hoy es manual, con recordatorio.
- **Impresión directa a impresoras Bluetooth de etiquetas.**
- **Dictado sin internet.** El botón Dictar usa el reconocimiento de voz de Chrome, que requiere conexión; el micrófono del teclado de Android también sirve.

### Qué NO pude probar

- **No lo probé en un teléfono Android real ni con la cámara real.** Verifiqué por separado que los QR generados (y el de la etiqueta PNG) los lee un decodificador independiente, pero la lectura con la cámara del teléfono no pudo ejercitarse aquí. Si el escáner interno no funcionara en tu teléfono, la cámara normal de Android lee las etiquetas y abre la ficha, o puedes escribir el código.
- No probé impresión física, el dictado por voz ni los pasos de GitHub en tu cuenta (están escritos de memoria y la pantalla de GitHub puede variar).
- Solo se probó con unos pocos rollos; no con miles de movimientos.

### Qué necesitaría un servicio de pago

Nada de lo que hay en la beta. Todo corre gratis en tu teléfono y en GitHub Pages.

---

## 9. Archivos

```
sitio/            ← esto es lo que se sube (23 archivos)
  index.html  estilos.css  manifest.webmanifest  sw.js  icono-*.png
  app.js nucleo.js estado.js        arranque, pantallas y datos en memoria
  logica.js                         reglas del inventario (sin pantalla)
  db.js                             base de datos y operaciones atómicas
  inventario.js pedidos.js ajustes.js operaciones.js   pantallas
  qr.js etiquetas.js escaner.js exportar.js demo.js ui.js instalar.js
pruebas/          ← pruebas automáticas (no se suben)
LEEME.md
```

Pruebas (opcionales, para quien programe): `node --test pruebas/logica.test.mjs` revisa las reglas de inventario. Los archivos `e2e_*.py` manejan la app en un Chromium móvil con Playwright; necesitan servir `sitio/` en `localhost:8765`.
