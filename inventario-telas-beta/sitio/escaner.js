// escaner.js — Lectura de códigos QR con la cámara trasera.
// Usa BarcodeDetector (viene dentro de Chrome para Android). No necesita internet ni librerías.
// Si el navegador no lo trae, la pantalla ofrece escribir el código y usar la cámara normal del teléfono.

export function soportaEscaner() {
  return typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
}

/** Extrae el código del rollo de lo que dice el QR (una URL con #/rollo/CÓDIGO) o de un texto simple. */
export function extraerCodigo(texto) {
  const t = String(texto || '').trim();
  const m = t.match(/#\/rollo\/([^/?#\s]+)/i);
  if (m) { try { return decodeURIComponent(m[1]).trim(); } catch { return m[1].trim(); } }
  if (/^[A-Za-z0-9][A-Za-z0-9._-]{0,40}$/.test(t)) return t;
  return null;
}

export async function iniciarEscaner(video, alDetectar, alError) {
  let detener = false;
  let stream = null;
  try {
    const formatos = await window.BarcodeDetector.getSupportedFormats();
    if (!formatos.includes('qr_code')) throw new Error('Este navegador no puede leer códigos QR.');
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
    video.srcObject = stream;
    video.setAttribute('playsinline', 'true');
    await video.play();
    let ultimo = 0;
    const ciclo = async (t) => {
      if (detener) return;
      if (t - ultimo > 150 && video.readyState >= 2) {
        ultimo = t;
        try {
          const r = await detector.detect(video);
          if (r.length && r[0].rawValue) { alDetectar(r[0].rawValue); return; }
        } catch { /* un cuadro fallido no importa */ }
      }
      requestAnimationFrame(ciclo);
    };
    requestAnimationFrame(ciclo);
  } catch (e) {
    alError?.(e);
  }
  const pista = () => stream?.getVideoTracks?.()[0];
  return {
    detener() {
      detener = true;
      try { stream?.getTracks().forEach((t) => t.stop()); } catch { /* ya detenida */ }
      video.srcObject = null;
    },
    tieneLinterna() { try { return !!pista()?.getCapabilities?.().torch; } catch { return false; } },
    async linterna(encendida) { try { await pista().applyConstraints({ advanced: [{ torch: encendida }] }); return true; } catch { return false; } },
  };
}
