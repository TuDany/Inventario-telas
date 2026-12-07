// ocr.js — Lectura de texto en fotografías con Tesseract.js (gratuito y de código abierto, licencia Apache 2.0).
//
// La FOTO NO SALE DEL TELÉFONO: el reconocimiento se hace aquí mismo. Lo que se descarga de internet
// (la primera vez) es el programa lector y su diccionario de español, desde el servidor público jsDelivr.

import { prepararParaOCR } from './imagen.js';
import { leerTSV, unirLecturas } from './hoja.js';

const LIBRERIA = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';

let cargando = null;
function cargarLibreria() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  cargando = cargando || new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = LIBRERIA; s.crossOrigin = 'anonymous';
    const fallar = () => { s.remove(); cargando = null; rej(new Error('No se pudo descargar el lector de texto. La primera vez necesita internet. Puedes capturar a mano o pegar texto de Google Lens.')); };
    s.onload = () => (window.Tesseract ? res(window.Tesseract) : fallar());
    s.onerror = fallar;
    setTimeout(() => { if (!window.Tesseract) fallar(); }, 30000);
    document.head.appendChild(s);
  });
  return cargando;
}

async function lienzoPreparado(blob) {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const escala = Math.min(2, 2400 / bmp.width, 3200 / bmp.height);
  const w = Math.round(bmp.width * escala), h = Math.round(bmp.height * escala);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const img = ctx.getImageData(0, 0, w, h);
  img.data.set(prepararParaOCR(img.data, w, h).data);
  ctx.putImageData(img, 0, 0);
  return c;
}

const limite = (promesa, ms, mensaje) => Promise.race([promesa, new Promise((_, rej) => setTimeout(() => rej(new Error(mensaje)), ms))]);

/**
 * Lee una fotografía. avisar(texto, avance 0..1) informa el progreso.
 * Devuelve { palabras, texto }.
 */
export async function leerFoto(blob, avisar = () => {}) {
  avisar('Preparando la foto…', 0.05);
  const lienzo = await lienzoPreparado(blob);
  avisar('Cargando el lector…', 0.12);
  const T = await cargarLibreria();
  let pasada = 0;
  const worker = await limite(T.createWorker('spa', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') avisar(`Leyendo la hoja (${pasada + 1} de 2)…`, 0.3 + pasada * 0.35 + (m.progress || 0) * 0.34);
      else avisar('Cargando el lector en español…', 0.15 + (m.progress || 0) * 0.13);
    },
  }), 90000, 'El lector tardó demasiado en cargar. Revisa tu internet e intenta de nuevo, o captura a mano.');
  try {
    const leer = async (modo) => {
      await worker.setParameters({ tessedit_pageseg_mode: modo });
      const { data } = await limite(worker.recognize(lienzo), 120000, 'La lectura tardó demasiado. Intenta con una foto más cercana.');
      return { palabras: leerTSV(data.tsv), texto: data.text || '' };
    };
    const a = await leer('6');   // la tabla
    pasada = 1;
    const b = await leer('11');  // texto suelto del encabezado
    avisar('Listo', 1);
    return { palabras: unirLecturas(a.palabras, b.palabras), texto: a.texto };
  } finally {
    await worker.terminate().catch(() => {});
  }
}
